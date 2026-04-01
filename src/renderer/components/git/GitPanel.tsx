import { useEffect, useCallback, useState, useRef } from 'react'
import { useGitStore } from '../../stores/git-store'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import type { GitFileChange, GitBranchInfo } from '../../../preload/types'
import './GitPanel.css'

// Re-export for compatibility
export type { GitFileChange }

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
  const openDiffView = useDockStore((s) => s.openDiffView)
  const dismissOverlay = useDockStore((s) => s.dismissOverlay)
  const [syncing, setSyncing] = useState(false)
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [branchPickerOpen, setBranchPickerOpen] = useState(false)
  const [branches, setBranches] = useState<GitBranchInfo[]>([])
  const [branchSearch, setBranchSearch] = useState('')
  const [branchSwitching, setBranchSwitching] = useState(false)
  const [showNewBranchCommit, setShowNewBranchCommit] = useState(false)
  const [newBranchName, setNewBranchName] = useState('')
  const newBranchInputRef = useRef<HTMLInputElement>(null)
  const branchPickerRef = useRef<HTMLDivElement>(null)
  const branchBtnRef = useRef<HTMLButtonElement>(null)
  const branchSearchRef = useRef<HTMLInputElement>(null)
  const [pickerPos, setPickerPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })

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

  const openBranchPicker = useCallback(async () => {
    if (!currentProjectPath) return
    if (branchBtnRef.current) {
      const rect = branchBtnRef.current.getBoundingClientRect()
      setPickerPos({ top: rect.bottom + 4, left: rect.left })
    }
    setBranchPickerOpen(true)
    setBranchSearch('')
    try {
      const list = await window.api.git.listBranches(currentProjectPath)
      setBranches(list.filter((b) => !b.remote))
    } catch {
      setBranches([])
    }
    setTimeout(() => branchSearchRef.current?.focus(), 50)
  }, [currentProjectPath])

  const handleCheckout = useCallback(async (branchName: string, create: boolean = false) => {
    if (!currentProjectPath) return
    setBranchSwitching(true)
    try {
      await window.api.git.checkout(currentProjectPath, branchName, create)
      doRefresh()
    } catch (err) {
      console.error('Checkout failed:', err)
    }
    setBranchSwitching(false)
    setBranchPickerOpen(false)
  }, [currentProjectPath, doRefresh])

  // Close branch picker on outside click
  useEffect(() => {
    if (!branchPickerOpen) return
    const handleClick = (e: MouseEvent) => {
      if (branchPickerRef.current && !branchPickerRef.current.contains(e.target as Node)) {
        setBranchPickerOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [branchPickerOpen])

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

  const handleUnstageAll = async () => {
    for (const change of stagedChanges) {
      await window.api.git.unstage(currentProjectPath, change.path)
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

  const handleCommitToNewBranch = async () => {
    if (!commitMessage.trim() || stagedChanges.length === 0 || !newBranchName.trim()) return
    try {
      await window.api.git.checkout(currentProjectPath, newBranchName.trim(), true)
      await window.api.git.commit(currentProjectPath, commitMessage.trim())
      setCommitMessage('')
      setNewBranchName('')
      setShowNewBranchCommit(false)
      doRefresh()
    } catch (err) {
      console.error('Commit to new branch failed:', err)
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

  const handleShowDiff = (change: GitFileChange) => {
    setSelectedFile(change.path)
    dismissOverlay()
    setTimeout(() => {
      openDiffView(change.path, currentProjectPath, change.staged)
    }, 50)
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
        <div className="git-branch" ref={branchPickerRef}>
          <button ref={branchBtnRef} className="git-branch-btn" onClick={openBranchPicker} title="Switch branch">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/>
            </svg>
            <span className="git-branch-name">{branch}</span>
            <svg className="git-branch-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>

          {branchPickerOpen && (
            <div className="git-branch-picker" style={{ top: pickerPos.top, left: pickerPos.left }}>
              <input
                ref={branchSearchRef}
                className="git-branch-search"
                placeholder="Switch or create branch..."
                value={branchSearch}
                onChange={(e) => setBranchSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setBranchPickerOpen(false)
                  if (e.key === 'Enter' && branchSearch.trim()) {
                    const match = branches.find((b) => b.name === branchSearch.trim())
                    if (match) {
                      handleCheckout(match.name)
                    } else {
                      handleCheckout(branchSearch.trim(), true)
                    }
                  }
                }}
              />
              {branchSwitching && (
                <div className="git-branch-picker-status">Switching...</div>
              )}
              <div className="git-branch-list">
                {branchSearch.trim() && !branches.some((b) => b.name === branchSearch.trim()) && (
                  <button
                    className="git-branch-item git-branch-item--create"
                    onClick={() => handleCheckout(branchSearch.trim(), true)}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                    </svg>
                    Create: {branchSearch.trim()}
                  </button>
                )}
                {branches
                  .filter((b) => !branchSearch || b.name.toLowerCase().includes(branchSearch.toLowerCase()))
                  .map((b) => (
                    <button
                      key={b.name}
                      className={`git-branch-item${b.current ? ' git-branch-item--current' : ''}`}
                      onClick={() => { if (!b.current) handleCheckout(b.name) }}
                      disabled={b.current}
                    >
                      {b.current && <span className="git-branch-check">&#10003;</span>}
                      <span className="git-branch-item-name">{b.name}</span>
                    </button>
                  ))}
              </div>
            </div>
          )}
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
        <div className="git-commit-actions">
          <button
            className="git-commit-btn"
            disabled={!commitMessage.trim() || stagedChanges.length === 0}
            onClick={handleCommit}
          >
            Commit
          </button>
          <button
            className="git-commit-dropdown-btn"
            disabled={!commitMessage.trim() || stagedChanges.length === 0}
            onClick={() => { setShowNewBranchCommit(!showNewBranchCommit); setTimeout(() => newBranchInputRef.current?.focus(), 50) }}
            title="Commit to new branch"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>
        </div>
        {showNewBranchCommit && (
          <div className="git-new-branch-commit">
            <input
              ref={newBranchInputRef}
              className="git-new-branch-input"
              placeholder="New branch name..."
              value={newBranchName}
              onChange={(e) => setNewBranchName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCommitToNewBranch()
                if (e.key === 'Escape') setShowNewBranchCommit(false)
              }}
            />
            <button
              className="git-commit-btn git-commit-btn--small"
              disabled={!newBranchName.trim() || !commitMessage.trim() || stagedChanges.length === 0}
              onClick={handleCommitToNewBranch}
            >
              Commit to New Branch
            </button>
          </div>
        )}
      </div>

      {/* Staged changes */}
      {stagedChanges.length > 0 && (
        <div className="git-section">
          <div className="git-section-header">
            <span className="git-section-title">Staged Changes</span>
            <span className="git-section-count">{stagedChanges.length}</span>
            <button className="git-section-action" onClick={handleUnstageAll} title="Unstage All">
              -
            </button>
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
