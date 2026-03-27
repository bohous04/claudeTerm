import { useState } from 'react'
import { useRepoStore, type FilterTab, type RepoInfo } from '../../stores/repo-store'
import { useProjectStore } from '../../stores/project-store'
import { useGitStore } from '../../stores/git-store'
import { useLayoutStore } from '../../stores/layout-store'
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

function getRepoStatus(repo: RepoInfo, currentProjectPath: string | null): RepoStatus {
  if (repo.isCloned && repo.localPath === currentProjectPath) return 'active'
  if (repo.isCloned && repo.hasLocalChanges) return 'stale'
  if (repo.isCloned) return 'cloned'
  return 'cloud'
}

const STATUS_LABEL: Record<RepoStatus, string> = {
  active: 'ACTIVE',
  cloned: 'CLONED',
  stale: 'STALE',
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
  const { filter, searchQuery, loading, githubToken, setFilter, setSearchQuery } = useRepoStore()
  const filteredRepos = useRepoStore((s) => s.getFilteredRepos())
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const [showTokenDialog, setShowTokenDialog] = useState(false)

  const handleRefresh = () => {
    if (!githubToken) {
      setShowTokenDialog(true)
      return
    }
    // TODO: fetch repos from GitHub API using token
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
        {loading && filteredRepos.length === 0 && (
          <span className="repo-loading">Loading...</span>
        )}
        {!loading && filteredRepos.length === 0 && (
          <span className="repo-empty">No repositories found</span>
        )}
        {filteredRepos.map((repo) => (
          <RepoItem
            key={repo.fullName}
            repo={repo}
            status={getRepoStatus(repo, currentProjectPath)}
          />
        ))}
      </div>

      <div className="repo-add-bar">
        <button className="repo-add-btn">+ Add Repository</button>
      </div>

      {showTokenDialog && (
        <GitHubTokenDialog onClose={() => setShowTokenDialog(false)} />
      )}
    </div>
  )
}

function RepoItem({ repo, status }: { repo: RepoInfo; status: RepoStatus }) {
  const setCurrentProject = useProjectStore((s) => s.setCurrentProject)
  const setActivePanel = useLayoutStore((s) => s.setActivePanel)
  const gitRefresh = useGitStore((s) => s.refresh)

  const handleClick = () => {
    if (repo.isCloned && repo.localPath) {
      setCurrentProject(repo.localPath)
      setActivePanel('files')
      // Refresh git status for the opened repo
      gitRefresh(repo.localPath)
      // Update last-used timestamp
      window.api.repo.updateLastUsed(repo.localPath)
    }
  }

  return (
    <div
      className={`repo-item ${repo.isCloned ? 'repo-item-clickable' : ''}`}
      onClick={handleClick}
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
          <button className="repo-clone-btn" onClick={(e) => { e.stopPropagation() }}>
            Clone
          </button>
        </div>
      )}
      {repo.isCloned && (
        <div className="repo-item-editors">
          <button
            className="repo-editor-btn"
            onClick={(e) => { e.stopPropagation() }}
            title="Open in VS Code"
          >
            VS Code
          </button>
          <button
            className="repo-editor-btn"
            onClick={(e) => { e.stopPropagation() }}
            title="Open in Cursor"
          >
            Cursor
          </button>
        </div>
      )}
    </div>
  )
}
