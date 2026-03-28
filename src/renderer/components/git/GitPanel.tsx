import { useEffect, useCallback, useState } from 'react'
import { useGitStore } from '../../stores/git-store'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import type { GitFileChange } from '../../../preload/types'
import './GitPanel.css'

const STATUS_LABELS: Record<GitFileChange['status'], string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  untracked: 'U',
  renamed: 'R'
}

const STATUS_CLASSES: Record<GitFileChange['status'], string> = {
  modified: 'status-modified',
  added: 'status-added',
  deleted: 'status-deleted',
  untracked: 'status-untracked',
  renamed: 'status-renamed'
}

export function GitPanel() {
  const {
    isRepo,
    branch,
    changes,
    commitMessage,
    loading,
    setCommitMessage,
    refresh
  } = useGitStore()
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const [syncing, setSyncing] = useState(false)
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [diffContent, setDiffContent] = useState<string | null>(null)

  const doRefresh = useCallback(() => {
    if (currentProjectPath) {
      refresh(currentProjectPath)
    }
  }, [refresh, currentProjectPath])

  useEffect(() => {
    doRefresh()
    const interval = setInterval(doRefresh, 5000)
    return () => clearInterval(interval)
  }, [doRefresh])

  if (!currentProjectPath) {
    return (
      <div className="git-panel">
        <span className="git-empty">Open a project to see source control</span>
      </div>
    )
  }

  if (loading && !isRepo && changes.length === 0) {
    return (
      <div className="git-panel">
        <span className="git-loading">Loading...</span>
      </div>
    )
  }

  if (!isRepo) {
    return (
      <div className="git-panel">
        <span className="git-empty">Not a git repository</span>
      </div>
    )
  }

  const stagedChanges = changes.filter((c) => c.staged)
  const unstagedChanges = changes.filter((c) => !c.staged)

  const handleStage = async (filePath: string) => {
    await window.api.git.stage(currentProjectPath, filePath)
    doRefresh()
  }

  const handleUnstage = async (filePath: string) => {
    await window.api.git.unstage(currentProjectPath, filePath)
    doRefresh()
  }

  const handleStageAll = async () => {
    for (const change of unstagedChanges) {
      await window.api.git.stage(currentProjectPath, change.path)
    }
    doRefresh()
  }

  const handleCommit = async () => {
    if (!commitMessage.trim() || stagedChanges.length === 0) return
    try {
      await window.api.git.commit(currentProjectPath, commitMessage.trim())
      setCommitMessage('')
      doRefresh()
    } catch (err) {
      console.error('Commit failed:', err)
    }
  }

  const handlePush = async () => {
    setSyncing(true)
    try {
      await window.api.git.push(currentProjectPath)
    } catch (err) {
      console.error('Push failed:', err)
    }
    doRefresh()
    setSyncing(false)
  }

  const handlePull = async () => {
    setSyncing(true)
    try {
      await window.api.git.pull(currentProjectPath)
    } catch (err) {
      console.error('Pull failed:', err)
    }
    doRefresh()
    setSyncing(false)
  }

  const handleDiscard = async (filePath: string) => {
    if (!confirm(`Discard changes in ${filePath.split('/').pop()}?`)) return
    await window.api.git.discard(currentProjectPath, filePath)
    doRefresh()
  }

  const handleDiscardAll = async () => {
    if (!confirm(`Discard ALL ${unstagedChanges.length} changes?`)) return
    for (const change of unstagedChanges) {
      await window.api.git.discard(currentProjectPath, change.path)
    }
    doRefresh()
  }

  const handleShowDiff = async (change: GitFileChange) => {
    setSelectedFile(change.path)
    try {
      const diff = await window.api.git.diff(currentProjectPath, change.path, change.staged)
      setDiffContent(diff)
    } catch {
      setDiffContent(null)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      handleCommit()
    }
  }

  return (
    <div className="git-panel">
      {/* Branch + sync */}
      <div className="git-branch-bar">
        <div className="git-branch">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/>
          </svg>
          <span className="git-branch-name">{branch}</span>
        </div>
        <div className="git-sync-actions">
          <button className="git-sync-btn" onClick={handlePull} disabled={syncing} title="Pull">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="8 17 12 21 16 17"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.29"/>
            </svg>
          </button>
          <button className="git-sync-btn" onClick={handlePush} disabled={syncing} title="Push">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>
            </svg>
          </button>
        </div>
      </div>

      {/* Commit area */}
      <div className="git-commit-area">
        <textarea
          className="git-commit-input"
          placeholder="Commit message"
          value={commitMessage}
          onChange={(e) => setCommitMessage(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={3}
        />
        <button
          className="git-commit-btn"
          disabled={!commitMessage.trim() || stagedChanges.length === 0}
          onClick={handleCommit}
        >
          Commit
        </button>
      </div>

      {/* Staged changes */}
      {stagedChanges.length > 0 && (
        <div className="git-section">
          <div className="git-section-header">
            <span className="git-section-title">Staged Changes</span>
            <span className="git-section-count">{stagedChanges.length}</span>
          </div>
          <div className="git-file-list">
            {stagedChanges.map((change) => (
              <FileItem
                key={`staged-${change.path}`}
                change={change}
                selected={selectedFile === change.path}
                onAction={() => handleUnstage(change.path)}
                onClick={() => handleShowDiff(change)}
                actionIcon="-"
                actionTitle="Unstage"
              />
            ))}
          </div>
        </div>
      )}

      {/* Unstaged changes */}
      <div className="git-section">
        <div className="git-section-header">
          <span className="git-section-title">Changes</span>
          <span className="git-section-count">{unstagedChanges.length}</span>
          {unstagedChanges.length > 0 && (
            <>
              <button className="git-section-action" onClick={handleDiscardAll} title="Discard All">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
              <button className="git-section-action" onClick={handleStageAll} title="Stage All">
                +
              </button>
            </>
          )}
        </div>
        <div className="git-file-list">
          {unstagedChanges.length === 0 && stagedChanges.length === 0 && (
            <span className="git-empty-section">No changes</span>
          )}
          {unstagedChanges.length === 0 && stagedChanges.length > 0 && (
            <span className="git-empty-section">No unstaged changes</span>
          )}
          {unstagedChanges.map((change) => (
            <FileItem
              key={`unstaged-${change.path}`}
              change={change}
              selected={selectedFile === change.path}
              onAction={() => handleStage(change.path)}
              onDiscard={() => handleDiscard(change.path)}
              onClick={() => handleShowDiff(change)}
              actionIcon="+"
              actionTitle="Stage"
            />
          ))}
        </div>
      </div>

      {/* Inline diff viewer */}
      {diffContent && selectedFile && (
        <div className="git-diff-section">
          <div className="git-diff-header">
            <span className="git-diff-filename">{selectedFile.split('/').pop()}</span>
            <button className="git-diff-close" onClick={() => { setDiffContent(null); setSelectedFile(null) }}>x</button>
          </div>
          <pre className="git-diff-content">{diffContent || 'No diff available (new file)'}</pre>
        </div>
      )}
    </div>
  )
}

function FileItem({
  change,
  selected,
  onAction,
  onDiscard,
  onClick,
  actionIcon,
  actionTitle
}: {
  change: GitFileChange
  selected?: boolean
  onAction: () => void
  onDiscard?: () => void
  onClick?: () => void
  actionIcon: string
  actionTitle: string
}) {
  const fileName = change.path.split('/').pop() || change.path
  const dirPath = change.path.includes('/')
    ? change.path.slice(0, change.path.lastIndexOf('/'))
    : ''

  return (
    <div className={`git-file-item ${selected ? 'git-file-item--selected' : ''}`} onClick={onClick}>
      <span className={`git-file-status ${STATUS_CLASSES[change.status]}`}>
        {STATUS_LABELS[change.status]}
      </span>
      <span className="git-file-name" title={change.path}>
        {fileName}
        {dirPath && <span className="git-file-dir">{dirPath}</span>}
      </span>
      <div className="git-file-actions">
        {onDiscard && (
          <button
            className="git-file-action git-file-action-discard"
            onClick={(e) => { e.stopPropagation(); onDiscard() }}
            title="Discard Changes"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        )}
        <button
          className="git-file-action"
          onClick={(e) => { e.stopPropagation(); onAction() }}
          title={actionTitle}
        >
          {actionIcon}
        </button>
      </div>
    </div>
  )
}
