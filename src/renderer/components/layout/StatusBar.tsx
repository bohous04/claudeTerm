import { useState, useEffect, useCallback } from 'react'
import { useGitStore } from '../../stores/git-store'
import { useProjectStore } from '../../stores/project-store'
import { useUpdaterStore } from '../../stores/updater-store'
import type { ContainerStatus } from '../../../preload/types'
import './StatusBar.css'

export function StatusBar() {
  const { isRepo, branch, changes } = useGitStore()
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const [containerState, setContainerState] = useState<ContainerStatus['state'] | null>(null)

  const updaterState = useUpdaterStore((s) => s.state)
  const currentVersion = useUpdaterStore((s) => s.currentVersion)

  const updateBadge = (() => {
    switch (updaterState.kind) {
      case 'available':
      case 'downloading':
        return { label: 'Updating…', kind: 'progress' as const, onClick: undefined }
      case 'downloaded':
        return {
          label: 'Update ready ↻',
          kind: 'ready' as const,
          onClick: () => {
            window.dispatchEvent(new CustomEvent('updater:open-settings'))
          }
        }
      default:
        return null
    }
  })()

  const refreshContainer = useCallback(async () => {
    if (!currentProjectPath) {
      setContainerState(null)
      return
    }
    try {
      const has = await window.api.container.hasConfig(currentProjectPath)
      if (has) {
        const s = await window.api.container.status(currentProjectPath)
        setContainerState(s.state)
      } else {
        setContainerState(null)
      }
    } catch {
      setContainerState(null)
    }
  }, [currentProjectPath])

  useEffect(() => {
    refreshContainer()
    const interval = setInterval(refreshContainer, 5000)
    return () => clearInterval(interval)
  }, [refreshContainer])

  const projectName = currentProjectPath
    ? currentProjectPath.split('/').pop() || currentProjectPath
    : null

  const added = changes.filter((c) => c.status === 'added' || c.status === 'untracked').length
  const modified = changes.filter((c) => c.status === 'modified' || c.status === 'renamed').length
  const deleted = changes.filter((c) => c.status === 'deleted').length

  return (
    <div className="statusbar">
      <div className="statusbar-left">
        {projectName ? (
          <span className="statusbar-item statusbar-project" title={currentProjectPath ?? ''}>
            {projectName}
          </span>
        ) : (
          <span className="statusbar-item">ClaudeTerm v{currentVersion}</span>
        )}
        {isRepo && branch && (
          <span className="statusbar-item statusbar-git">
            <span className="statusbar-branch-icon">{'\u2195'}</span>
            {branch}
          </span>
        )}
        {isRepo && changes.length > 0 && (
          <span className="statusbar-item statusbar-changes">
            {added > 0 && <span className="statusbar-added">+{added}</span>}
            {modified > 0 && <span className="statusbar-modified">~{modified}</span>}
            {deleted > 0 && <span className="statusbar-deleted">-{deleted}</span>}
          </span>
        )}
      </div>
      <div className="statusbar-right">
        {currentProjectPath && containerState && (
          <span className={`statusbar-item statusbar-env statusbar-env-${containerState}`}>
            <span
              className="statusbar-env-dot"
              style={{
                backgroundColor: containerState === 'running' ? '#5cb85c'
                  : containerState === 'starting' ? '#e8a048'
                  : '#666'
              }}
            />
            {containerState === 'running' ? 'Container' : containerState === 'starting' ? 'Starting...' : 'Host'}
          </span>
        )}
        {currentProjectPath && !containerState && (
          <span className="statusbar-item statusbar-env statusbar-env-host">
            <span className="statusbar-env-dot" style={{ backgroundColor: '#666' }} />
            Host
          </span>
        )}
        {updateBadge && updateBadge.kind === 'ready' ? (
          <button
            type="button"
            className="statusbar-item statusbar-update-pill"
            aria-label="Update ready, click to install"
            onClick={updateBadge.onClick}
          >
            {updateBadge.label}
          </button>
        ) : updateBadge ? (
          <span className="statusbar-item statusbar-update-progress">
            {updateBadge.label}
          </span>
        ) : null}
        <span className="statusbar-item">ClaudeTerm v{currentVersion}</span>
      </div>
    </div>
  )
}
