import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { useRepoStore, type FilterTab, type RepoInfo } from '../../stores/repo-store'
import { useProjectStore } from '../../stores/project-store'
import { useGitStore } from '../../stores/git-store'
import { useLayoutStore } from '../../stores/layout-store'
import { ContextMenu, type ContextMenuAction } from '../explorer/ContextMenu'
import { GitHubTokenDialog } from './GitHubTokenDialog'
import './RepoPanel.css'

function formatRelativeTime(timestamp: number | null): string {
  if (!timestamp) return ''
  const now = Date.now()
  const diffMs = now - timestamp
  const diffSec = Math.floor(diffMs / 1000)
  const diffMin = Math.floor(diffSec / 60)
  const diffHr = Math.floor(diffMin / 60)
  const diffDay = Math.floor(diffHr / 24)
  const diffWeek = Math.floor(diffDay / 7)
  const diffMonth = Math.floor(diffDay / 30)

  if (diffSec < 60) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  if (diffHr < 24) return `${diffHr}h ago`
  if (diffDay < 7) return `${diffDay}d ago`
  if (diffWeek < 5) return `${diffWeek}w ago`
  return `${diffMonth}mo ago`
}

type RepoStatus = 'active' | 'cloned' | 'stale' | 'cloud'

const STALE_THRESHOLD_DAYS = 5

function getRepoStatus(repo: RepoInfo, currentProjectPath: string | null, runningPaths: Set<string>): RepoStatus {
  if (repo.isCloned && repo.localPath === currentProjectPath) return 'active'
  if (repo.isCloned && repo.localPath && runningPaths.has(repo.localPath)) return 'active'
  if (repo.isCloned && repo.hasLocalChanges && repo.lastUsed) {
    const daysSince = (Date.now() - repo.lastUsed) / (1000 * 60 * 60 * 24)
    if (daysSince >= STALE_THRESHOLD_DAYS) return 'stale'
  }
  if (repo.isCloned) return 'cloned'
  return 'cloud'
}

const STATUS_LABEL: Record<RepoStatus, string> = {
  active: 'ACTIVE',
  cloned: 'CLONED',
  stale: 'INACTIVE',
  cloud: 'CLOUD'
}

const STATUS_CLASS: Record<RepoStatus, string> = {
  active: 'repo-badge-active',
  cloned: 'repo-badge-cloned',
  stale: 'repo-badge-stale',
  cloud: 'repo-badge-cloud'
}

const FILTER_TABS: { key: FilterTab; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'cloned', label: 'Cloned' },
  { key: 'cloud', label: 'Cloud' },
  { key: 'manual', label: 'Manual' }
]

export function RepoPanel() {
  const { filter, searchQuery, loading, githubToken, setFilter, setSearchQuery, setLoading, setRepos, setGithubToken, repos, manualRepos, addManualRepo } = useRepoStore()
  const filteredRepos = useMemo(() => {
    const combined = [...repos, ...manualRepos]
    const query = searchQuery.toLowerCase()
    const manualNames = new Set(manualRepos.map((r) => r.fullName))
    let result = combined
    if (query) {
      result = result.filter(
        (r) => r.name.toLowerCase().includes(query) || r.fullName.toLowerCase().includes(query)
      )
    }
    switch (filter) {
      case 'cloned': result = result.filter((r) => r.isCloned); break
      case 'cloud': result = result.filter((r) => !r.isCloned && !manualNames.has(r.fullName)); break
      case 'manual': result = result.filter((r) => manualNames.has(r.fullName)); break
    }
    result.sort((a, b) => {
      if (a.isCloned && !b.isCloned) return -1
      if (!a.isCloned && b.isCloned) return 1
      if (a.isCloned && b.isCloned) return (b.lastUsed ?? 0) - (a.lastUsed ?? 0)
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    })
    return result
  }, [repos, manualRepos, filter, searchQuery])
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const [showTokenDialog, setShowTokenDialog] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [runningPaths, setRunningPaths] = useState<Set<string>>(new Set())

  // Load token from config on mount
  useEffect(() => {
    window.api.config.get('githubToken').then((token: string) => {
      if (token) setGithubToken(token)
    })
  }, [setGithubToken])

  // Poll running container paths — guard against no-op re-renders
  useEffect(() => {
    const poll = () => {
      window.api.container.listAll().then((list) => {
        const paths = list.filter(c => c.state === 'running').map(c => c.projectPath).sort()
        setRunningPaths(prev => {
          const prevArr = [...prev].sort()
          if (prevArr.length === paths.length && prevArr.every((p, i) => p === paths[i])) return prev
          return new Set(paths)
        })
      }).catch(() => {})
    }
    poll()
    const interval = setInterval(poll, 5000)
    return () => clearInterval(interval)
  }, [])

  const fetchAttempted = useRef(false)

  const fetchRepos = useCallback(async (token: string) => {
    setLoading(true)
    setError(null)
    fetchAttempted.current = true
    try {
      const fetched = await window.api.repo.fetchGitHub(token)
      setRepos(fetched)
    } catch (err: any) {
      const msg = err?.message || ''
      if (msg.includes('fetch failed') || msg.includes('ENOTFOUND') || msg.includes('network')) {
        setError('Network error — check your internet connection')
      } else if (msg.includes('401') || msg.includes('Bad credentials')) {
        setError('Invalid GitHub token — please update it in settings')
      } else if (msg.includes('403') || msg.includes('rate limit')) {
        setError('GitHub rate limit reached — try again later')
      } else if (msg.includes('ETIMEDOUT') || msg.includes('timeout')) {
        setError('Request timed out — try again')
      } else {
        setError('Could not load repositories')
      }
    } finally {
      setLoading(false)
    }
  }, [setLoading, setRepos])

  // Auto-fetch once when token becomes available — don't retry on remount after failure
  useEffect(() => {
    if (githubToken && repos.length === 0 && !loading && !fetchAttempted.current) {
      fetchRepos(githubToken)
    }
  }, [githubToken]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleRefresh = () => {
    if (!githubToken) {
      setShowTokenDialog(true)
      return
    }
    fetchRepos(githubToken)
  }

  const handleDeleteRepo = useCallback(async (repo: RepoInfo) => {
    if (!repo.localPath) return
    const name = repo.localPath.split('/').pop() || repo.name
    // Use a simple confirm check — but confirm doesn't work in Electron 35
    // So we just proceed with deletion (the context menu click is intentional enough)
    try {
      await window.api.repo.delete(repo.localPath)
      // Update store: mark as not cloned for GitHub repos, remove manual repos entirely
      if (repo.cloneUrl) {
        setRepos(repos.map((r) =>
          r.fullName === repo.fullName
            ? { ...r, isCloned: false, localPath: null, lastUsed: null }
            : r
        ))
      } else {
        // Manual repo — remove entirely
        setRepos(repos.filter((r) => r.fullName !== repo.fullName))
      }
      window.dispatchEvent(new CustomEvent('app-toast', { detail: `Deleted ${name}` }))
    } catch {
      window.dispatchEvent(new CustomEvent('app-toast', { detail: `Failed to delete ${name}` }))
    }
  }, [repos, setRepos])

  const handleAddLocal = async () => {
    const folderPath = await window.api.file.openFolder()
    if (!folderPath) return
    const name = folderPath.split('/').pop() || folderPath
    const isRepo = await window.api.git.isRepo(folderPath)
    addManualRepo({
      name,
      fullName: `local/${name}`,
      cloneUrl: '',
      description: '',
      language: null,
      size: 0,
      isPrivate: false,
      updatedAt: new Date().toISOString(),
      localPath: folderPath,
      isCloned: true,
      lastUsed: Date.now(),
      hasLocalChanges: isRepo
    })
  }

  return (
    <div className="repo-panel">
      <div className="repo-search-bar">
        <input
          className="repo-search-input"
          type="text"
          placeholder="Search repositories..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <button
          className="repo-refresh-btn"
          onClick={handleRefresh}
          title="Refresh repositories"
          disabled={loading}
        >
          &#8635;
        </button>
      </div>

      <div className="repo-filter-tabs">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.key}
            className={`repo-filter-tab ${filter === tab.key ? 'repo-filter-tab-active' : ''}`}
            onClick={() => setFilter(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="repo-list">
        {!githubToken && filteredRepos.length === 0 && (
          <div className="repo-tutorial">
            <div className="repo-tutorial-title">Connect GitHub</div>
            <p className="repo-tutorial-desc">
              Link your GitHub account to discover and manage all your repositories from ClaudeTerm.
            </p>

            <div className="repo-tutorial-steps">
              <div className="repo-tutorial-step">
                <span className="repo-tutorial-step-num">1</span>
                <div className="repo-tutorial-step-content">
                  <strong>Create a Personal Access Token</strong>
                  <p>
                    Go to <span className="repo-tutorial-link" onClick={() => {
                      window.api.window.platform // just to verify api exists
                      // Open in default browser
                      const url = 'https://github.com/settings/tokens/new'
                      window.open(url, '_blank')
                    }}>github.com/settings/tokens</span> and create a new token (classic).
                  </p>
                </div>
              </div>

              <div className="repo-tutorial-step">
                <span className="repo-tutorial-step-num">2</span>
                <div className="repo-tutorial-step-content">
                  <strong>Select scopes</strong>
                  <p>Enable these permissions:</p>
                  <div className="repo-tutorial-scopes">
                    <code>repo</code> <span className="repo-tutorial-scope-desc">-- Full access to repositories</span><br />
                    <code>read:org</code> <span className="repo-tutorial-scope-desc">-- Read org membership (for org repos)</span>
                  </div>
                </div>
              </div>

              <div className="repo-tutorial-step">
                <span className="repo-tutorial-step-num">3</span>
                <div className="repo-tutorial-step-content">
                  <strong>Enter token and your accounts</strong>
                  <p>Paste your token (starts with <code>ghp_</code>), then enter your GitHub username and any org names to discover repos from.</p>
                </div>
              </div>
            </div>

            <button className="repo-tutorial-btn" onClick={() => setShowTokenDialog(true)}>
              Enter GitHub Token
            </button>

            <p className="repo-tutorial-note">
              Your token is stored locally and never sent anywhere except GitHub's API.
            </p>
          </div>
        )}
        {error && (
          <div className="repo-error">
            <span>{error}</span>
            <button className="repo-error-retry" onClick={handleRefresh}>Retry</button>
          </div>
        )}
        {!error && githubToken && loading && filteredRepos.length === 0 && (
          <span className="repo-loading">Loading repositories...</span>
        )}
        {!error && githubToken && !loading && filteredRepos.length === 0 && (
          <span className="repo-empty">No repositories found</span>
        )}
        {filteredRepos.map((repo) => (
          <RepoItem
            key={repo.fullName}
            repo={repo}
            status={getRepoStatus(repo, currentProjectPath, runningPaths)}
            onDelete={handleDeleteRepo}
          />
        ))}
      </div>

      <div className="repo-add-bar">
        <button className="repo-add-btn" onClick={handleAddLocal}>+ Add Repository</button>
      </div>

      {showTokenDialog && (
        <GitHubTokenDialog onClose={() => setShowTokenDialog(false)} />
      )}
    </div>
  )
}

function RepoItem({ repo, status, onDelete }: { repo: RepoInfo; status: RepoStatus; onDelete: (repo: RepoInfo) => void }) {
  const setCurrentProject = useProjectStore((s) => s.setCurrentProject)
  const setActivePanel = useLayoutStore((s) => s.setActivePanel)
  const gitRefresh = useGitStore((s) => s.refresh)
  const setRepos = useRepoStore((s) => s.setRepos)
  const repos = useRepoStore((s) => s.repos)
  const [cloning, setCloning] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)

  const handleClick = () => {
    if (repo.isCloned && repo.localPath) {
      setCurrentProject(repo.localPath)
      setActivePanel('files')
      gitRefresh(repo.localPath)
      window.api.repo.updateLastUsed(repo.localPath)
    }
  }

  const handleClone = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (cloning) return
    setCloning(true)
    try {
      const localPath = await window.api.repo.clone(repo.cloneUrl, repo.name)
      // Update the repo in the store to reflect cloned state
      setRepos(repos.map((r) =>
        r.fullName === repo.fullName
          ? { ...r, isCloned: true, localPath, lastUsed: Date.now() }
          : r
      ))
      // Open it
      setCurrentProject(localPath)
      setActivePanel('files')
      gitRefresh(localPath)
    } catch (err: any) {
      const msg = err?.message || ''
      if (msg.includes('fetch failed') || msg.includes('ENOTFOUND') || msg.includes('network')) {
        alert('Clone failed — check your internet connection')
      } else if (msg.includes('already exists')) {
        alert('Clone failed — folder already exists')
      } else {
        alert('Clone failed — please try again')
      }
    } finally {
      setCloning(false)
    }
  }

  const handleOpenExternal = async (e: React.MouseEvent, editor: 'vscode' | 'cursor') => {
    e.stopPropagation()
    if (repo.localPath) {
      await window.api.repo.openInExternal(repo.localPath, editor)
    }
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    if (!repo.isCloned) return
    e.preventDefault()
    e.stopPropagation()
    setCtxMenu({ x: e.clientX, y: e.clientY })
  }

  const contextActions: ContextMenuAction[] = []
  if (repo.isCloned && repo.localPath) {
    contextActions.push(
      {
        label: 'Open in ClaudeTerm',
        onClick: handleClick
      },
      {
        label: window.api.window.platform === 'darwin' ? 'Reveal in Finder' : 'Show in Explorer',
        onClick: () => { if (repo.localPath) window.api.file.showInFolder(repo.localPath) }
      },
      {
        label: 'Copy Path',
        onClick: () => { if (repo.localPath) window.api.clipboard.writeText(repo.localPath) }
      },
      { label: '', separator: true, onClick: () => {} },
      {
        label: 'Delete Cloned Repo',
        danger: true,
        onClick: () => onDelete(repo)
      }
    )
  }

  return (
    <>
    <div
      className={`repo-item ${repo.isCloned ? 'repo-item-clickable' : ''}`}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
    >
      <div className="repo-item-header">
        <span className="repo-item-name">{repo.name}</span>
        <span className={`repo-badge ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>
      </div>
      <div className="repo-item-meta">
        {repo.lastUsed && (
          <span className="repo-item-time">{formatRelativeTime(repo.lastUsed)}</span>
        )}
        {repo.language && <span className="repo-item-lang">{repo.language}</span>}
        {repo.isPrivate && <span className="repo-item-private">private</span>}
      </div>
      {status === 'stale' && (
        <div className="repo-item-warning">
          Uncommitted changes
        </div>
      )}
      {!repo.isCloned && (
        <div className="repo-item-actions">
          <button
            className="repo-clone-btn"
            onClick={handleClone}
            disabled={cloning}
          >
            {cloning ? 'Cloning...' : 'Clone'}
          </button>
        </div>
      )}
      {repo.isCloned && (
        <div className="repo-item-editors">
          <button
            className="repo-editor-btn"
            onClick={(e) => handleOpenExternal(e, 'vscode')}
            title="Open in VS Code"
          >
            VS Code
          </button>
          <button
            className="repo-editor-btn"
            onClick={(e) => handleOpenExternal(e, 'cursor')}
            title="Open in Cursor"
          >
            Cursor
          </button>
        </div>
      )}
    </div>
    {ctxMenu && (
      <ContextMenu
        x={ctxMenu.x}
        y={ctxMenu.y}
        actions={contextActions}
        onClose={() => setCtxMenu(null)}
      />
    )}
    </>
  )
}
