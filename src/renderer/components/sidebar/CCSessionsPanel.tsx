import { useState, useEffect, useCallback, useMemo } from 'react'
import { useWorktreeStore } from '../../stores/worktree-store'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import { ContextMenu, type ContextMenuAction } from '../explorer/ContextMenu'
import { timeAgo } from '../../utils'
import './CCSessionsPanel.css'

interface ContextMenuState {
  x: number
  y: number
  sessionId: string
}

export function CCSessionsPanel() {
  const { sessions, ccSessions, viewingProjectPath, setViewingProjectPath, refresh } =
    useWorktreeStore()
  const { currentProjectPath, containerId } = useProjectStore()

  const [projects, setProjects] = useState<
    { projectPath: string; projectName: string; containerId: string }[]
  >([])
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const focusSessionTab = useDockStore((s) => s.focusSessionTab)

  useEffect(() => {
    if (!viewingProjectPath && currentProjectPath) {
      setViewingProjectPath(currentProjectPath)
    }
  }, [currentProjectPath, viewingProjectPath, setViewingProjectPath])

  useEffect(() => {
    window.api.worktree.listProjects().then(setProjects).catch(() => setProjects([]))
  }, [])

  const doRefresh = useCallback(() => {
    const proj = projects.find((p) => p.projectPath === viewingProjectPath)
    if (proj) {
      refresh(proj.containerId, proj.projectPath)
    } else if (containerId && currentProjectPath) {
      refresh(containerId, currentProjectPath)
    }
  }, [projects, viewingProjectPath, containerId, currentProjectPath, refresh])

  useEffect(() => {
    doRefresh()
    const id = setInterval(doRefresh, 5_000)
    return () => clearInterval(id)
  }, [doRefresh])

  const hasMainCC = ccSessions.some((c) => !c.isWorktree)
  const activeSessions = useMemo(() => sessions.filter(s => s.status === 'active'), [sessions])
  const dormantSessions = useMemo(() => sessions.filter(s => s.status === 'dormant'), [sessions])
  const hasAnySessions = hasMainCC || sessions.length > 0

  function handleWorktreeContextMenu(e: React.MouseEvent, sessionId: string) {
    e.preventDefault()
    setContextMenu({ x: e.clientX, y: e.clientY, sessionId })
  }

  function buildContextActions(sessionId: string): ContextMenuAction[] {
    return [
      {
        label: 'Merge to main',
        onClick: () => window.api.worktree.resolve(sessionId, 'merge')
      },
      {
        label: 'Rebase onto main',
        onClick: () => window.api.worktree.resolve(sessionId, 'rebase')
      },
      {
        label: 'Stash changes',
        onClick: () => window.api.worktree.resolve(sessionId, 'stash')
      },
      { label: '', separator: true },
      {
        label: 'Delete worktree',
        danger: true,
        onClick: () => window.api.worktree.remove(sessionId)
      }
    ]
  }

  return (
    <div className="cc-sessions-panel">
      {!hasAnySessions && (
        <p className="cc-sessions-empty">
          No active CC sessions. Type <code>cc</code> or <code>cctree</code> in a container
          terminal.
        </p>
      )}

      {hasMainCC && (
        <div className="cc-session-row" onClick={() => containerId && focusSessionTab(null, containerId)}>
          <span className="cc-session-indicator active" />
          <div className="cc-session-info">
            <span className="cc-session-name">main checkout</span>
          </div>
          <span className="cc-session-meta">running</span>
        </div>
      )}

      {activeSessions.length > 0 && (
        <div className="cc-sessions-section-header">Worktrees</div>
      )}

      {activeSessions.map((s) => (
        <div
          key={s.id}
          className="cc-session-row"
          onClick={() => containerId && focusSessionTab(s.id, containerId)}
          onContextMenu={(e) => handleWorktreeContextMenu(e, s.id)}
        >
          <span className="cc-session-indicator active" />
          <div className="cc-session-info">
            <span className="cc-session-name">{s.name}</span>
            <span className="cc-session-branch">{s.branch}</span>
          </div>
          <span className="cc-session-meta">running</span>
        </div>
      ))}

      {dormantSessions.length > 0 && (
        <div className="cc-sessions-section-header">Inactive Sessions</div>
      )}

      {dormantSessions.map((s) => (
        <div
          key={s.id}
          className="cc-session-row dormant"
          onClick={() => containerId && focusSessionTab(s.id, containerId)}
          onContextMenu={(e) => handleWorktreeContextMenu(e, s.id)}
        >
          <span className="cc-session-indicator dormant" />
          <div className="cc-session-info">
            <span className="cc-session-name">{s.name}</span>
            <span className="cc-session-branch">{s.branch}</span>
          </div>
          <span className="cc-session-meta">{timeAgo(s.createdAt)}</span>
        </div>
      ))}

      {projects.length > 1 && (
        <div className="cc-sessions-project-switch">
          <select
            value={viewingProjectPath ?? ''}
            onChange={(e) => setViewingProjectPath(e.target.value || null)}
          >
            {projects.map((p) => (
              <option key={p.projectPath} value={p.projectPath}>
                {p.projectName}
              </option>
            ))}
          </select>
        </div>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          actions={buildContextActions(contextMenu.sessionId)}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  )
}
