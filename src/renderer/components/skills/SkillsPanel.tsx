import { useState, useEffect, useCallback } from 'react'
import { useProjectStore } from '../../stores/project-store'
import type { SyncItem } from '../../../preload/types'
import './SkillsPanel.css'

type SyncStatus = 'idle' | 'syncing' | 'error'

export function SkillsPanel() {
  const { currentProjectPath } = useProjectStore()

  const [items, setItems] = useState<SyncItem[]>([])
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [conflicts, setConflicts] = useState<string[]>([])
  const [repoConfigured, setRepoConfigured] = useState<boolean | null>(null)
  const [repoUrlInput, setRepoUrlInput] = useState('')

  const loadItems = useCallback(async () => {
    try {
      if (currentProjectPath) {
        const projectItems = await window.api.sync.listProject(currentProjectPath)
        setItems(projectItems)
      } else {
        const cloudItems = await window.api.sync.listCloud()
        setItems(cloudItems)
      }
    } catch {
      // Sync repo likely not configured
      setItems([])
    }
  }, [currentProjectPath])

  const checkRepo = useCallback(async () => {
    try {
      const config = await window.api.config.load()
      if (config.syncRepoUrl) {
        setRepoConfigured(true)
        await loadItems()
      } else {
        setRepoConfigured(false)
      }
    } catch {
      setRepoConfigured(false)
    }
  }, [loadItems])

  useEffect(() => {
    checkRepo()
  }, [checkRepo])

  const handleInitRepo = async () => {
    if (!repoUrlInput.trim()) return
    setSyncStatus('syncing')
    setError(null)
    try {
      await window.api.config.set('syncRepoUrl', repoUrlInput.trim())
      await window.api.sync.init(repoUrlInput.trim())
      setRepoConfigured(true)
      await loadItems()
      setSyncStatus('idle')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize sync repo')
      setSyncStatus('error')
    }
  }

  const handleSyncNow = async () => {
    setSyncStatus('syncing')
    setError(null)
    setConflicts([])
    try {
      const pullResult = await window.api.sync.pull()
      if (pullResult.conflicts.length > 0) {
        setConflicts(pullResult.conflicts)
      }
      await window.api.sync.push()
      await loadItems()
      setSyncStatus('idle')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed')
      setSyncStatus('error')
    }
  }

  const handlePullToProject = async () => {
    if (!currentProjectPath) return
    setSyncStatus('syncing')
    setError(null)
    try {
      await window.api.sync.fetchToProject(currentProjectPath)
      await loadItems()
      setSyncStatus('idle')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pull failed')
      setSyncStatus('error')
    }
  }

  const handlePushItem = async (item: SyncItem) => {
    if (!currentProjectPath) return
    setSyncStatus('syncing')
    setError(null)
    try {
      await window.api.sync.pushItem(currentProjectPath, item.path, item.type)
      await window.api.sync.push()
      await loadItems()
      setSyncStatus('idle')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Push failed')
      setSyncStatus('error')
    }
  }

  const handlePushAll = async () => {
    if (!currentProjectPath) return
    setSyncStatus('syncing')
    setError(null)
    try {
      await window.api.sync.pushAll(currentProjectPath)
      await window.api.sync.push()
      await loadItems()
      setSyncStatus('idle')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Push all failed')
      setSyncStatus('error')
    }
  }

  const formatTime = (ms: number) => {
    const date = new Date(ms)
    const now = Date.now()
    const diffMs = now - ms
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 1) return 'just now'
    if (diffMins < 60) return `${diffMins}m ago`
    const diffHours = Math.floor(diffMins / 60)
    if (diffHours < 24) return `${diffHours}h ago`
    const diffDays = Math.floor(diffHours / 24)
    if (diffDays < 7) return `${diffDays}d ago`
    return date.toLocaleDateString()
  }

  // Empty state: no sync repo configured
  if (repoConfigured === false) {
    return (
      <div className="skills-panel">
        <div className="skills-empty-state">
          <span className="skills-empty-icon">&#9741;</span>
          <span className="skills-empty-title">No sync repo configured</span>
          <span className="skills-empty-desc">
            Enter a Git repository URL to sync your skills and MCP configs across projects.
          </span>
          <input
            className="skills-repo-input"
            type="text"
            placeholder="https://github.com/you/claude-sync.git"
            value={repoUrlInput}
            onChange={(e) => setRepoUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleInitRepo()
            }}
          />
          <button
            className="skills-init-btn"
            onClick={handleInitRepo}
            disabled={!repoUrlInput.trim() || syncStatus === 'syncing'}
          >
            {syncStatus === 'syncing' ? 'Connecting...' : 'Connect Sync Repo'}
          </button>
          {error && <span className="skills-error">{error}</span>}
        </div>
      </div>
    )
  }

  // Loading state
  if (repoConfigured === null) {
    return (
      <div className="skills-panel">
        <span className="skills-loading">Loading...</span>
      </div>
    )
  }

  const skills = items.filter((i) => i.type === 'skill')
  const mcps = items.filter((i) => i.type === 'mcp')
  const hasLocalItems = items.some((i) => i.source === 'local' || i.source === 'both')

  return (
    <div className="skills-panel">
      {/* Toolbar */}
      <div className="skills-toolbar">
        <button
          className="skills-sync-btn"
          onClick={handleSyncNow}
          disabled={syncStatus === 'syncing'}
          title="Pull latest + push local changes"
        >
          <span className={`skills-sync-icon ${syncStatus === 'syncing' ? 'spinning' : ''}`}>
            &#8635;
          </span>
          {syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}
        </button>
      </div>

      {/* Error banner */}
      {error && (
        <div className="skills-error-banner">
          <span>{error}</span>
          <button className="skills-error-dismiss" onClick={() => setError(null)}>
            &#10005;
          </button>
        </div>
      )}

      {/* Conflict banner */}
      {conflicts.length > 0 && (
        <div className="skills-conflict-banner">
          <span className="skills-conflict-icon">&#9888;</span>
          <span>{conflicts.length} conflict{conflicts.length > 1 ? 's' : ''} detected. Resolve manually in sync repo.</span>
        </div>
      )}

      {/* Project context */}
      {currentProjectPath && (
        <div className="skills-project-bar">
          <span className="skills-project-label">Project:</span>
          <span className="skills-project-path" title={currentProjectPath}>
            {currentProjectPath.split('/').pop()}
          </span>
        </div>
      )}

      {/* Skills section */}
      <div className="skills-section">
        <div className="skills-section-header">
          <span className="skills-section-title">Skills</span>
          <span className="skills-section-count">{skills.length}</span>
        </div>
        <div className="skills-item-list">
          {skills.length === 0 && (
            <span className="skills-empty-section">No skills found</span>
          )}
          {skills.map((item) => (
            <SyncItemRow
              key={item.path}
              item={item}
              formatTime={formatTime}
              onPush={() => handlePushItem(item)}
              canPush={!!currentProjectPath && (item.source === 'local' || item.source === 'both')}
            />
          ))}
        </div>
      </div>

      {/* MCP Configs section */}
      <div className="skills-section">
        <div className="skills-section-header">
          <span className="skills-section-title">MCP Configs</span>
          <span className="skills-section-count">{mcps.length}</span>
        </div>
        <div className="skills-item-list">
          {mcps.length === 0 && (
            <span className="skills-empty-section">No MCP configs found</span>
          )}
          {mcps.map((item) => (
            <SyncItemRow
              key={item.path}
              item={item}
              formatTime={formatTime}
              onPush={() => handlePushItem(item)}
              canPush={!!currentProjectPath && (item.source === 'local' || item.source === 'both')}
            />
          ))}
        </div>
      </div>

      {/* Bulk actions */}
      {currentProjectPath && (
        <div className="skills-bulk-actions">
          <button
            className="skills-action-btn skills-action-pull"
            onClick={handlePullToProject}
            disabled={syncStatus === 'syncing'}
            title="Copy cloud items into this project"
          >
            &#8595; Pull to project
          </button>
          {hasLocalItems && (
            <button
              className="skills-action-btn skills-action-push"
              onClick={handlePushAll}
              disabled={syncStatus === 'syncing'}
              title="Push all local items to sync repo"
            >
              &#8593; Push all from project
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function SyncItemRow({
  item,
  formatTime,
  onPush,
  canPush
}: {
  item: SyncItem
  formatTime: (ms: number) => string
  onPush: () => void
  canPush: boolean
}) {
  const sourceBadgeClass =
    item.source === 'both'
      ? 'skills-badge-synced'
      : item.source === 'cloud'
        ? 'skills-badge-cloud'
        : 'skills-badge-local'

  const sourceBadgeLabel =
    item.source === 'both' ? 'Synced' : item.source === 'cloud' ? 'Cloud' : 'Local'

  return (
    <div className="skills-item">
      <div className="skills-item-main">
        {item.conflicted && <span className="skills-item-conflict" title="Conflict">&#9888;</span>}
        <span className="skills-item-name" title={item.path}>
          {item.name}
        </span>
        <span className={`skills-badge ${sourceBadgeClass}`}>{sourceBadgeLabel}</span>
      </div>
      <div className="skills-item-meta">
        <span className="skills-item-time">{formatTime(item.lastModified)}</span>
        {canPush && (
          <button
            className="skills-item-push"
            onClick={onPush}
            title="Push to sync repo"
          >
            &#8593; Push
          </button>
        )}
      </div>
    </div>
  )
}
