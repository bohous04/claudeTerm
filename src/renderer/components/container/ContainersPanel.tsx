import { useState, useEffect, useCallback } from 'react'
import { useProjectStore } from '../../stores/project-store'
import { useLayoutStore } from '../../stores/layout-store'
import { useDockStore } from '../../stores/dock-store'
import { ContextMenu, type ContextMenuAction } from '../explorer/ContextMenu'
import './ContainersPanel.css'

interface ContainerEntry {
  projectLabel: string
  projectPath: string
  containerId: string
  state: string
}

const STATE_COLORS: Record<string, string> = {
  running: '#5cb85c',
  exited: '#666',
  created: '#666',
  paused: '#e8a048',
}

export function ContainersPanel() {
  const [containers, setContainers] = useState<ContainerEntry[]>([])
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; entry: ContainerEntry } | null>(null)
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const setCurrentProject = useProjectStore((s) => s.setCurrentProject)
  const setContainerId = useProjectStore((s) => s.setContainerId)
  const setActivePanel = useLayoutStore((s) => s.setActivePanel)
  const closeContainerTabs = useDockStore((s) => s.closeContainerTabs)
  const focusContainerTab = useDockStore((s) => s.focusContainerTab)

  const refresh = useCallback(async () => {
    try {
      const list = await window.api.container.listAll()
      setContainers(list)
    } catch {
      setContainers([])
    }
  }, [])

  useEffect(() => {
    refresh()
    const interval = setInterval(refresh, 5000)
    return () => clearInterval(interval)
  }, [refresh])

  const handleSelect = (entry: ContainerEntry) => {
    if (!entry.projectPath) return
    // Same project — just focus existing terminal tab, don't reset state
    if (entry.projectPath === currentProjectPath) {
      focusContainerTab(entry.containerId)
      setActivePanel('files')
      return
    }
    setCurrentProject(entry.projectPath)
    // Set containerId immediately for running containers to avoid DockerPrompt flash
    if (entry.state === 'running') {
      setContainerId(entry.containerId)
      focusContainerTab(entry.containerId)
    }
    setActivePanel('files')
  }

  const handleStart = async (entry: ContainerEntry) => {
    if (!entry.projectPath) return
    try {
      const cId = await window.api.container.start(entry.projectPath)
      if (entry.projectPath === currentProjectPath) setContainerId(cId)
    } catch { /* ignore */ }
    refresh()
  }

  const handleStop = async (entry: ContainerEntry) => {
    if (!entry.projectPath) return
    try {
      await window.api.container.stop(entry.projectPath)
      closeContainerTabs(entry.containerId)
      if (entry.projectPath === currentProjectPath) setContainerId(null)
    } catch { /* ignore */ }
    refresh()
  }

  const handleRestart = async (entry: ContainerEntry) => {
    if (!entry.projectPath) return
    try {
      await window.api.container.stop(entry.projectPath)
      closeContainerTabs(entry.containerId)
      // Don't null containerId — start will set the new one, avoiding double effect trigger
      const cId = await window.api.container.start(entry.projectPath)
      if (entry.projectPath === currentProjectPath) setContainerId(cId)
    } catch { /* ignore */ }
    refresh()
  }

  const handleRemove = async (entry: ContainerEntry) => {
    if (!entry.projectPath) return
    try {
      if (entry.state === 'running') {
        await window.api.container.stop(entry.projectPath)
      }
      closeContainerTabs(entry.containerId)
      if (entry.projectPath === currentProjectPath) setContainerId(null)
      await window.api.container.remove(entry.projectPath)
    } catch { /* ignore */ }
    refresh()
  }

  const handleCloseTabs = (entry: ContainerEntry) => {
    closeContainerTabs(entry.containerId)
  }

  const getContextActions = (entry: ContainerEntry): ContextMenuAction[] => {
    const actions: ContextMenuAction[] = []
    if (entry.state !== 'running') {
      actions.push({ label: 'Start', onClick: () => handleStart(entry) })
    }
    if (entry.state === 'running') {
      actions.push({ label: 'Stop', onClick: () => handleStop(entry) })
      actions.push({ label: 'Restart', onClick: () => handleRestart(entry) })
    }
    if (entry.projectPath === currentProjectPath && entry.state === 'running') {
      actions.push({ label: '', separator: true })
      actions.push({ label: 'Close terminals', onClick: () => handleCloseTabs(entry) })
    }
    actions.push({ label: '', separator: true })
    actions.push({ label: 'Delete', danger: true, onClick: () => handleRemove(entry) })
    return actions
  }

  if (containers.length === 0) {
    return (
      <div className="containers-panel">
        <div className="containers-empty">
          <span className="containers-empty-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="7" width="20" height="14" rx="2" ry="2"/>
              <path d="M16 3h-8l-2 4h12z"/>
            </svg>
          </span>
          <span className="containers-empty-title">No containers</span>
          <span className="containers-empty-desc">
            Open a project and start a dev container to see it here.
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="containers-panel">
      {containers.map((entry) => {
        const isActive = entry.projectPath === currentProjectPath
        const color = STATE_COLORS[entry.state] || '#666'
        return (
          <div
            key={entry.containerId}
            className={`containers-item ${isActive ? 'containers-item--active' : ''}`}
            onClick={() => handleSelect(entry)}
            onContextMenu={(e) => {
              e.preventDefault()
              setCtxMenu({ x: e.clientX, y: e.clientY, entry })
            }}
          >
            <span className="containers-dot" style={{ backgroundColor: color }} />
            <div className="containers-item-info">
              <span className="containers-item-name">{entry.projectLabel}</span>
              <span className="containers-item-state">{entry.state}</span>
            </div>
            {isActive && <span className="containers-item-current">current</span>}
          </div>
        )
      })}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          actions={getContextActions(ctxMenu.entry)}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  )
}
