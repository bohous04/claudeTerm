import { useState, useEffect, useCallback } from 'react'
import { ContextMenu, type ContextMenuAction } from '../explorer/ContextMenu'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import type { SyncItem, LocalClaudeItem, ContainerItem } from '../../../preload/types'
import './SkillsPanel.css'

type SyncStatus = 'idle' | 'syncing' | 'error'

function friendlySyncError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (msg.includes('fetch failed') || msg.includes('ENOTFOUND') || msg.includes('network'))
    return 'Network error — check your internet connection'
  if (msg.includes('Authentication') || msg.includes('401') || msg.includes('403'))
    return 'Authentication failed — check your Git credentials'
  if (msg.includes('not a git repository') || msg.includes('does not exist'))
    return 'Sync repo not found — check the URL in settings'
  if (msg.includes('ETIMEDOUT') || msg.includes('timeout'))
    return 'Request timed out — try again'
  if (msg.includes('conflict') || msg.includes('CONFLICT'))
    return 'Merge conflicts detected — resolve manually'
  return fallback
}

export function SkillsPanel() {
  const { currentProjectPath } = useProjectStore()

  const [items, setItems] = useState<SyncItem[]>([])
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [conflicts, setConflicts] = useState<string[]>([])
  const [repoConfigured, setRepoConfigured] = useState<boolean | null>(null)
  const [repoUrlInput, setRepoUrlInput] = useState('')
  const [localItems, setLocalItems] = useState<LocalClaudeItem[]>([])
  const [hiddenLocalItems, setHiddenLocalItems] = useState<string[]>([])
  const [containerItems, setContainerItems] = useState<ContainerItem[]>([])
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
    sync: false, project: false, container: false, syncPush: true, local: true
  })
  const toggleSection = (key: string) => setCollapsed(prev => ({ ...prev, [key]: !prev[key] }))
  const openMarkdownFile = useDockStore((s) => s.openMarkdownFile)
  const dismissOverlay = useDockStore((s) => s.dismissOverlay)
  const containerId = useProjectStore((s) => s.containerId)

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

  const loadContainerItems = useCallback(async () => {
    if (!currentProjectPath || !containerId) { setContainerItems([]); return }
    try {
      const items = await window.api.container.listContainerItems(currentProjectPath)
      setContainerItems(items)
    } catch {
      setContainerItems([])
    }
  }, [currentProjectPath, containerId])

  const loadLocalItems = useCallback(async () => {
    try {
      const items = await window.api.sync.listLocal()
      setLocalItems(items)
      const hidden = await window.api.config.get('hiddenLocalItems') as string[] | null
      if (hidden) setHiddenLocalItems(hidden)
    } catch {
      setLocalItems([])
    }
  }, [])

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
    loadLocalItems()
    loadContainerItems()
  }, [checkRepo, loadLocalItems, loadContainerItems])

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
      setError(friendlySyncError(err, 'Could not connect to sync repo'))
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
      setError(friendlySyncError(err, 'Sync failed — try again'))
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
      setError(friendlySyncError(err, 'Pull failed — try again'))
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
      setError(friendlySyncError(err, 'Push failed — try again'))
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
      setError(friendlySyncError(err, 'Push all failed — try again'))
      setSyncStatus('error')
    }
  }

  const handleOpenLocalItem = (item: LocalClaudeItem) => {
    // Only skills (.md files) are openable — MCPs/hooks are config entries
    if (!item.path || !item.path.endsWith('.md')) return
    dismissOverlay()
    setTimeout(() => openMarkdownFile(item.path), 50)
  }

  const handleOpenSyncItem = (item: SyncItem) => {
    if (!item.path) return
    dismissOverlay()
    setTimeout(() => openMarkdownFile(item.path), 50)
  }

  const handleHideLocalItem = async (item: LocalClaudeItem) => {
    const key = `${item.type}:${item.name}`
    const updated = [...hiddenLocalItems, key]
    setHiddenLocalItems(updated)
    await window.api.config.set('hiddenLocalItems', updated)
  }

  const handlePushLocalItem = async (item: LocalClaudeItem) => {
    if (!repoConfigured) return
    setSyncStatus('syncing')
    setError(null)
    try {
      await window.api.sync.pushItem('', item.path, item.type)
      await window.api.sync.push()
      await loadItems()
      setSyncStatus('idle')
    } catch (err) {
      setError(friendlySyncError(err, 'Push failed — try again'))
      setSyncStatus('error')
    }
  }

  const handleRemoveFromSync = async (item: SyncItem) => {
    setSyncStatus('syncing')
    setError(null)
    try {
      await window.api.sync.removeFromSync(item.type, item.name)
      await window.api.sync.push()
      await loadItems()
      setSyncStatus('idle')
      window.dispatchEvent(new CustomEvent('app-toast', { detail: `Removed ${item.name} from sync` }))
    } catch (err) {
      setError(friendlySyncError(err, 'Remove failed'))
      setSyncStatus('error')
    }
  }

  const handlePushSyncToContainer = async (item: ContainerItem | SyncItem) => {
    if (!currentProjectPath) return
    const subdir = 'type' in item
      ? (item.type === 'skill' ? 'skills' : item.type === 'mcp' ? 'mcp-configs' : item.type === 'agent' ? 'agents' : item.type === 'plugin' ? 'plugins' : 'hooks')
      : (item as ContainerItem).subdir
    const name = item.name
    setSyncStatus('syncing')
    try {
      await window.api.container.pushSyncToContainer(currentProjectPath, subdir, name)
      await loadContainerItems()
      setSyncStatus('idle')
      window.dispatchEvent(new CustomEvent('app-toast', { detail: `Pushed ${name} to container` }))
    } catch (err) {
      setError(friendlySyncError(err, 'Push to container failed'))
      setSyncStatus('error')
    }
  }

  const handleRemoveFromContainer = async (item: ContainerItem) => {
    if (!currentProjectPath) return
    setSyncStatus('syncing')
    try {
      await window.api.container.removeFromContainer(currentProjectPath, item.subdir, item.name)
      await loadContainerItems()
      setSyncStatus('idle')
      window.dispatchEvent(new CustomEvent('app-toast', { detail: `Removed ${item.name} from container` }))
    } catch (err) {
      setError(friendlySyncError(err, 'Remove from container failed'))
      setSyncStatus('error')
    }
  }

  const visibleLocalItems = localItems.filter(
    (item) => !hiddenLocalItems.includes(`${item.type}:${item.name}`)
  )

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
            Sync your skills and MCP configs across projects using a private Git repository.
            MCP configs may contain API tokens — keep this repo private.
          </span>

          <div className="skills-tutorial">
            <div className="skills-tutorial-title">How to get a repo URL:</div>
            <ol className="skills-tutorial-steps">
              <li>Go to <strong>GitHub</strong> and click <strong>New Repository</strong> (+)</li>
              <li>Name it something like <code>claude-sync</code></li>
              <li>Set it to <strong>Private</strong></li>
              <li>Click <strong>Create repository</strong></li>
              <li>Copy the HTTPS URL and paste it below</li>
            </ol>
          </div>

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

        {visibleLocalItems.length > 0 && (
          <div className="skills-local-section">
            <div className="skills-section-header skills-section-header--toggle" onClick={() => toggleSection('local')}>
              <span className={`skills-section-chevron ${!collapsed.local ? 'skills-section-chevron--open' : ''}`}>&#9654;</span>
              <span className="skills-section-title">Local Claude Code</span>
              <span className="skills-section-count">{visibleLocalItems.length}</span>
            </div>
            {!collapsed.local && (
            <div className="skills-item-list">
              {visibleLocalItems.map((item) => (
                <LocalItemRow
                  key={`${item.type}-${item.name}`}
                  item={item}
                  onOpen={handleOpenLocalItem}
                  onHide={handleHideLocalItem}
                  onPush={repoConfigured ? handlePushLocalItem : undefined}
                />
              ))}
            </div>
            )}
          </div>
        )}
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
  const agents = items.filter((i) => i.type === 'agent')
  const hooks = items.filter((i) => i.type === 'hook')
  const plugins = items.filter((i) => i.type === 'plugin')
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

      {/* ═══ IN SYNC ═══ */}
      <div className="skills-group">
        <div className="skills-group-header" onClick={() => toggleSection('sync')}>
          <span className={`skills-section-chevron ${!collapsed.sync ? 'skills-section-chevron--open' : ''}`}>&#9654;</span>
          <span className="skills-group-title">In Sync</span>
          <span className="skills-section-count">{items.length}</span>
        </div>
        {!collapsed.sync && (
          <div className="skills-group-body">
            {items.length === 0 && <span className="skills-empty-section">No synced items</span>}
            {([
              { label: 'Skills', list: skills },
              { label: 'MCPs', list: mcps },
              { label: 'Agents', list: agents },
              { label: 'Hooks', list: hooks },
              { label: 'Plugins', list: plugins },
            ] as const).map(({ label, list }) => list.length > 0 && (
              <div key={label}>
                <div className="skills-category-label">{label}</div>
                {list.map((item) => (
                  <SyncItemRow
                    key={`sync-${item.type}-${item.name}`}
                    item={item}
                    formatTime={formatTime}
                    onPush={() => handlePushItem(item)}
                    canPush={!!currentProjectPath && (item.source === 'local' || item.source === 'both')}
                    onRemove={() => handleRemoveFromSync(item)}
                    onOpen={() => handleOpenSyncItem(item)}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ═══ PROJECT ═══ */}
      {currentProjectPath && (
        <div className="skills-group skills-group--project">
          <div className="skills-group-header" onClick={() => toggleSection('project')}>
            <span className={`skills-section-chevron ${!collapsed.project ? 'skills-section-chevron--open' : ''}`}>&#9654;</span>
            <span className="skills-group-title">{currentProjectPath.split('/').pop()}</span>
            {containerId && containerItems.length > 0 && (
              <span className="skills-section-count">{containerItems.length}</span>
            )}
          </div>
          {!collapsed.project && (
            <div className="skills-group-body">
              {/* Container items */}
              {containerId && (
                <div className="skills-item-list">
                  {containerItems.length === 0 && <span className="skills-empty-section">Empty</span>}
                  {([
                    { label: 'Skills', list: containerItems.filter(i => i.type === 'skill') },
                    { label: 'MCPs', list: containerItems.filter(i => i.type === 'mcp') },
                    { label: 'Agents', list: containerItems.filter(i => i.type === 'agent') },
                    { label: 'Hooks', list: containerItems.filter(i => i.type === 'hook') },
                    { label: 'Plugins', list: containerItems.filter(i => i.type === 'plugin') },
                  ] as const).map(({ label, list }) => list.length > 0 && (
                    <div key={label}>
                      <div className="skills-category-label">{label}</div>
                      {list.map((item) => (
                        <div className="skills-item" key={`container-${item.subdir}-${item.name}`}>
                          <div className="skills-item-main">
                            <span className="skills-item-name">{item.name}</span>
                            <span className={`skills-badge skills-badge-type-${item.type}`}>{item.type}</span>
                          </div>
                          <div className="skills-local-item-actions" style={{ opacity: 1 }}>
                            <button className="skills-local-action" onClick={() => handlePushItem({ name: item.name, path: '', type: item.type as any, source: 'local', lastModified: Date.now(), conflicted: false })} title="Add to sync">&#8593; Sync</button>
                            <button className="skills-local-action skills-local-action--hide" onClick={() => handleRemoveFromContainer(item)} title="Remove">&#10005;</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* Push from sync to container */}
              {containerId && (() => {
                const pushable = items.filter(i => (i.source === 'cloud' || i.source === 'both') && !containerItems.some(c => c.name === i.name))
                if (pushable.length === 0) return null
                return (
                  <div className="skills-section skills-section--sync-push">
                    <div className="skills-section-header skills-section-header--toggle" onClick={() => toggleSection('syncPush')}>
                      <span className={`skills-section-chevron ${!collapsed.syncPush ? 'skills-section-chevron--open' : ''}`}>&#9654;</span>
                      <span className="skills-section-title">Push to Container</span>
                      <span className="skills-section-count">{pushable.length}</span>
                    </div>
                    {!collapsed.syncPush && (
                      <div className="skills-item-list">
                        {pushable.map(item => (
                          <div className="skills-item" key={`sync-push-${item.type}-${item.name}`}>
                            <div className="skills-item-main">
                              <span className="skills-item-name">{item.name}</span>
                              <span className={`skills-badge skills-badge-type-${item.type}`}>{item.type}</span>
                            </div>
                            <div className="skills-local-item-actions" style={{ opacity: 1 }}>
                              <button className="skills-local-action" onClick={() => handlePushSyncToContainer(item)} title="Push to container">&#8594; Push</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* Pull to project */}
              <div className="skills-group-actions">
                <button className="skills-action-btn skills-action-pull" onClick={handlePullToProject} disabled={syncStatus === 'syncing'}>&#8595; Pull all to project</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══ LOCAL CLAUDE CODE ═══ */}
      {visibleLocalItems.length > 0 && (
        <div className="skills-group skills-local-section">
          <div className="skills-group-header" onClick={() => toggleSection('local')}>
            <span className={`skills-section-chevron ${!collapsed.local ? 'skills-section-chevron--open' : ''}`}>&#9654;</span>
            <span className="skills-group-title">Local Claude Code</span>
            <span className="skills-section-count">{visibleLocalItems.length}</span>
          </div>
          {!collapsed.local && (
            <div className="skills-group-body">
              {visibleLocalItems.map(item => (
                <LocalItemRow key={`${item.type}-${item.name}`} item={item} onOpen={handleOpenLocalItem} onHide={handleHideLocalItem} onPush={handlePushLocalItem} />
              ))}
            </div>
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
  canPush,
  onRemove,
  onOpen
}: {
  item: SyncItem
  formatTime: (ms: number) => string
  onPush: () => void
  canPush: boolean
  onRemove: () => void
  onOpen?: () => void
}) {
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)

  const sourceBadgeClass =
    item.source === 'both'
      ? 'skills-badge-synced'
      : item.source === 'cloud'
        ? 'skills-badge-cloud'
        : 'skills-badge-local'

  const sourceBadgeLabel =
    item.source === 'both' ? 'Synced' : item.source === 'cloud' ? 'Cloud' : 'Local'

  const contextActions: ContextMenuAction[] = [
    ...(canPush ? [{ label: 'Push to sync', onClick: onPush }] : []),
    {
      label: 'Remove from sync',
      danger: true,
      onClick: onRemove
    }
  ]

  return (
    <>
      <div className={`skills-item ${onOpen ? 'skills-item--clickable' : ''}`} onClick={onOpen} onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY }) }}>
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
      {ctxMenu && (
        <ContextMenu x={ctxMenu.x} y={ctxMenu.y} actions={contextActions} onClose={() => setCtxMenu(null)} />
      )}
    </>
  )
}

function LocalItemRow({
  item,
  onOpen,
  onHide,
  onPush
}: {
  item: LocalClaudeItem
  onOpen: (item: LocalClaudeItem) => void
  onHide: (item: LocalClaudeItem) => void
  onPush?: (item: LocalClaudeItem) => void
}) {
  return (
    <div className="skills-item skills-local-item" onClick={() => onOpen(item)}>
      <div className="skills-item-main">
        <span className="skills-item-name" title={item.path}>{item.name}</span>
        <span className={`skills-badge skills-badge-type-${item.type}`}>{item.type}</span>
      </div>
      <div className="skills-local-item-actions">
        {onPush && (
          <button
            className="skills-local-action"
            onClick={(e) => { e.stopPropagation(); onPush(item) }}
            title="Push to sync repo"
          >
            &#8593; Sync
          </button>
        )}
        <button
          className="skills-local-action skills-local-action--hide"
          onClick={(e) => { e.stopPropagation(); onHide(item) }}
          title="Hide from list"
        >
          &#10005;
        </button>
      </div>
    </div>
  )
}
