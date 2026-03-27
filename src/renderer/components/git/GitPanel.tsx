import { useEffect, useCallback } from 'react'
import { useGitStore } from '../../stores/git-store'
import type { GitFileChange } from '../../../preload/types'
import './GitPanel.css'

// TODO: replace with actual project path from a workspace store
const CWD = process.cwd?.() || '/Users/michallenert/My Repositories/terminal_app'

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

  const doRefresh = useCallback(() => {
    refresh(CWD)
  }, [refresh])

  useEffect(() => {
    doRefresh()
    const interval = setInterval(doRefresh, 5000)
    return () => clearInterval(interval)
  }, [doRefresh])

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
        <span className="sidebar-empty">Not a git repository</span>
      </div>
    )
  }

  const stagedChanges = changes.filter((c) => c.staged)
  const unstagedChanges = changes.filter((c) => !c.staged)

  const handleStage = async (filePath: string) => {
    await window.api.git.stage(CWD, filePath)
    doRefresh()
  }

  const handleUnstage = async (filePath: string) => {
    await window.api.git.unstage(CWD, filePath)
    doRefresh()
  }

  const handleStageAll = async () => {
    for (const change of unstagedChanges) {
      await window.api.git.stage(CWD, change.path)
    }
    doRefresh()
  }

  const handleCommit = async () => {
    if (!commitMessage.trim() || stagedChanges.length === 0) return
    try {
      await window.api.git.commit(CWD, commitMessage.trim())
      setCommitMessage('')
      doRefresh()
    } catch (err) {
      console.error('Commit failed:', err)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      handleCommit()
    }
  }

  return (
    <div className="git-panel">
      <div className="git-branch">
        <span className="git-branch-icon">&#9826;</span>
        <span className="git-branch-name">{branch}</span>
      </div>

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
                onAction={() => handleUnstage(change.path)}
                actionIcon="-"
                actionTitle="Unstage"
              />
            ))}
          </div>
        </div>
      )}

      <div className="git-section">
        <div className="git-section-header">
          <span className="git-section-title">Changes</span>
          <span className="git-section-count">{unstagedChanges.length}</span>
          {unstagedChanges.length > 0 && (
            <button
              className="git-section-action"
              onClick={handleStageAll}
              title="Stage All"
            >
              +
            </button>
          )}
        </div>
        <div className="git-file-list">
          {unstagedChanges.length === 0 && (
            <span className="git-empty-section">No unstaged changes</span>
          )}
          {unstagedChanges.map((change) => (
            <FileItem
              key={`unstaged-${change.path}`}
              change={change}
              onAction={() => handleStage(change.path)}
              actionIcon="+"
              actionTitle="Stage"
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function FileItem({
  change,
  onAction,
  actionIcon,
  actionTitle
}: {
  change: GitFileChange
  onAction: () => void
  actionIcon: string
  actionTitle: string
}) {
  const fileName = change.path.split('/').pop() || change.path
  const dirPath = change.path.includes('/')
    ? change.path.slice(0, change.path.lastIndexOf('/'))
    : ''

  return (
    <div className="git-file-item">
      <span className={`git-file-status ${STATUS_CLASSES[change.status]}`}>
        {STATUS_LABELS[change.status]}
      </span>
      <span className="git-file-name" title={change.path}>
        {fileName}
        {dirPath && <span className="git-file-dir">{dirPath}</span>}
      </span>
      <button
        className="git-file-action"
        onClick={onAction}
        title={actionTitle}
      >
        {actionIcon}
      </button>
    </div>
  )
}
