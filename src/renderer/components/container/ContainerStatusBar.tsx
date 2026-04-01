import { useState, useEffect, useCallback } from 'react'
import type { ContainerStatus } from '../../../preload/types'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import './ContainerStatusBar.css'

interface Props {
  projectPath: string | null
}

const STATE_COLORS: Record<ContainerStatus['state'], string> = {
  running: '#50c878',
  starting: '#f0a050',
  stopped: '#ff6b6b',
  error: '#ff6b6b',
}

const STATE_LABELS: Record<ContainerStatus['state'], string> = {
  running: 'Running',
  starting: 'Starting',
  stopped: 'Stopped',
  error: 'Error',
}

export function ContainerStatusBar({ projectPath }: Props) {
  const [status, setStatus] = useState<ContainerStatus | null>(null)
  const [hasConfig, setHasConfig] = useState(false)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    if (!projectPath) {
      setStatus(null)
      setHasConfig(false)
      return
    }
    try {
      const has = await window.api.container.hasConfig(projectPath)
      setHasConfig(has)
      if (has) {
        const s = await window.api.container.status(projectPath)
        setStatus(s)
      } else {
        setStatus(null)
      }
    } catch {
      setStatus(null)
      setHasConfig(false)
    }
  }, [projectPath])

  useEffect(() => {
    refresh()
    const interval = setInterval(refresh, 5000)
    return () => clearInterval(interval)
  }, [refresh])

  const handleStart = useCallback(async () => {
    if (!projectPath || busy) return
    setBusy(true)
    try {
      const cId = await window.api.container.start(projectPath)
      setContainerId(cId)
    } catch { /* status will show error */ }
    await refresh()
    setBusy(false)
  }, [projectPath, busy, refresh, setContainerId])

  const closeContainerTabs = useDockStore((s) => s.closeContainerTabs)
  const setContainerId = useProjectStore((s) => s.setContainerId)

  const handleStop = useCallback(async () => {
    if (!projectPath || busy) return
    setBusy(true)
    try {
      const cId = useProjectStore.getState().containerId
      await window.api.container.stop(projectPath)
      if (cId) closeContainerTabs(cId)
      setContainerId(null)
    } catch { /* ignore */ }
    await refresh()
    setBusy(false)
  }, [projectPath, busy, refresh, closeContainerTabs, setContainerId])

  const handleRebuild = useCallback(async () => {
    if (!projectPath || busy) return
    setBusy(true)
    try {
      await window.api.container.rebuild(projectPath)
    } catch { /* status will show error */ }
    await refresh()
    setBusy(false)
  }, [projectPath, busy, refresh])

  if (!hasConfig || !status) return null

  const state = status.state

  return (
    <div className="container-statusbar">
      <span
        className="container-statusbar-indicator"
        title={STATE_LABELS[state]}
        style={{
          display: 'inline-block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          backgroundColor: STATE_COLORS[state],
          marginRight: 6,
        }}
      />
      <span className="container-statusbar-label">{STATE_LABELS[state]}</span>

      {status.ports.length > 0 && (
        <span className="container-statusbar-ports">
          {status.ports.map((p) => `${p.host}:${p.container}`).join(', ')}
        </span>
      )}

      <div className="container-statusbar-actions">
        {(state === 'stopped' || state === 'error') && (
          <button
            className="container-statusbar-btn"
            onClick={handleStart}
            disabled={busy}
            title="Start container"
          >
            {'\u25B6'}
          </button>
        )}
        {state === 'running' && (
          <button
            className="container-statusbar-btn"
            onClick={handleStop}
            disabled={busy}
            title="Stop container"
          >
            {'\u25A0'}
          </button>
        )}
        {(state === 'running' || state === 'error') && (
          <button
            className="container-statusbar-btn"
            onClick={handleRebuild}
            disabled={busy}
            title="Rebuild container"
          >
            {'\u21BB'}
          </button>
        )}
      </div>
    </div>
  )
}
