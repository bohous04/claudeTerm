import { useState, useEffect, useCallback, useRef } from 'react'
import type { ContainerStatus } from '../../../preload/types'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import { DevcontainerEditor } from './DevcontainerEditor'
import './ContainerPanel.css'

function friendlyContainerError(raw: string): string {
  const msg = raw.toLowerCase()
  if (msg.includes('docker') && (msg.includes('not running') || msg.includes('not found') || msg.includes('cannot connect')))
    return 'Docker is not running — start Docker Desktop'
  if (msg.includes('image') && (msg.includes('not found') || msg.includes('pull')))
    return 'Container image not found — check devcontainer.json'
  if (msg.includes('port') && msg.includes('already'))
    return 'Port already in use — stop the other container or change ports'
  if (msg.includes('permission') || msg.includes('denied'))
    return 'Permission denied — check Docker permissions'
  if (msg.includes('timeout') || msg.includes('timed out'))
    return 'Container start timed out — try again'
  if (msg.includes('no such file') || msg.includes('enoent'))
    return 'Config file missing — try rebuilding'
  if (msg.includes('already in use') || msg.includes('conflict'))
    return 'Container name conflict — try again (old container will be cleaned up)'
  // Strip file paths and stack traces
  const firstLine = raw.split('\n')[0]
  if (firstLine.includes('/') && firstLine.includes(':'))
    return 'Container failed to start — check config and try again'
  return firstLine.length > 80 ? firstLine.slice(0, 80) + '...' : firstLine
}

interface Props {
  projectPath: string
}

const STATE_COLORS: Record<ContainerStatus['state'], string> = {
  running: '#5cb85c',
  starting: '#e8a048',
  stopped: '#666666',
  error: '#d9534f',
}

const STATE_LABELS: Record<ContainerStatus['state'], string> = {
  running: 'Running',
  starting: 'Starting...',
  stopped: 'Stopped',
  error: 'Error',
}

export function ContainerPanel({ projectPath }: Props) {
  const [status, setStatus] = useState<ContainerStatus | null>(null)
  const [hasConfig, setHasConfig] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showEditor, setShowEditor] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const [showLogs, setShowLogs] = useState(false)
  const [debugMode, setDebugMode] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)
  const setContainerId = useProjectStore((s) => s.setContainerId)
  const closeContainerTabs = useDockStore((s) => s.closeContainerTabs)

  const refresh = useCallback(async () => {
    try {
      const has = await window.api.container.hasConfig(projectPath)
      setHasConfig(has)
      const s = await window.api.container.status(projectPath)
      setStatus(s)
      if (s.error) setError(friendlyContainerError(s.error))
      if (s.state === 'running' && s.containerId && s.containerId !== useProjectStore.getState().containerId) {
        setContainerId(s.containerId)
      }
    } catch {
      setStatus(null)
    }
  }, [projectPath, setContainerId])

  useEffect(() => {
    refresh()
    const interval = setInterval(refresh, 5000)
    window.api.config.get('debugMode').then((v: boolean) => setDebugMode(!!v))
    return () => clearInterval(interval)
  }, [refresh])

  // Listen for container build logs
  useEffect(() => {
    return window.api.container.onLog((logProjectPath, log) => {
      if (logProjectPath === projectPath) {
        setLogs((prev) => {
          const updated = [...prev, log.trim()].slice(-50)
          return updated
        })
        requestAnimationFrame(() => {
          logRef.current?.scrollTo(0, logRef.current.scrollHeight)
        })
      }
    })
  }, [projectPath])

  const handleStart = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    setLogs([])
    setShowLogs(true)
    try {
      const cId = await window.api.container.start(projectPath)
      setContainerId(cId)
    } catch (err: any) {
      setError(friendlyContainerError(err?.message || 'Failed to start'))
    }
    await refresh()
    setBusy(false)
  }

  const handleStop = async () => {
    if (busy) return
    setBusy(true)
    try {
      await window.api.container.stop(projectPath)
      closeContainerTabs()
      setContainerId(null)
    } catch { /* ignore */ }
    await refresh()
    setBusy(false)
  }

  const handleRebuild = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await window.api.container.rebuild(projectPath)
    } catch (err: any) {
      setError(friendlyContainerError(err?.message || 'Failed to rebuild'))
    }
    await refresh()
    setBusy(false)
  }

  const handleAutoGenerate = async () => {
    if (busy) return
    setBusy(true)
    try {
      await window.api.container.autoGenerate(projectPath)
      setHasConfig(true)
    } catch (err: any) {
      setError(friendlyContainerError(err?.message || 'Failed to generate config'))
    }
    await refresh()
    setBusy(false)
  }

  const state = status?.state || 'stopped'

  return (
    <>
      <div className="container-panel">
        <div className="container-panel-header">
          <span className="container-panel-title">Dev Container</span>
        </div>

        {!hasConfig ? (
          <div className="container-panel-empty">
            <p>No devcontainer.json found.</p>
            <div className="container-panel-empty-actions">
              <button className="container-panel-btn container-panel-btn-primary" onClick={handleAutoGenerate} disabled={busy}>
                {busy ? 'Generating...' : 'Auto-detect & Generate'}
              </button>
              <button className="container-panel-btn" onClick={() => setShowEditor(true)}>
                Create Manually
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="container-panel-status">
              <div className="container-panel-state-row">
                <span
                  className="container-panel-dot"
                  style={{ backgroundColor: STATE_COLORS[state] }}
                />
                <span className="container-panel-state-label">{STATE_LABELS[state]}</span>
                {busy && <span className="container-panel-busy">...</span>}
              </div>

              {error && (
                <div className="container-panel-error">{error}</div>
              )}

              {status?.ports && status.ports.length > 0 && (
                <div className="container-panel-ports">
                  Ports: {status.ports.map((p) => `${p.host}:${p.container}`).join(', ')}
                </div>
              )}

              <div className="container-panel-actions">
                {(state === 'stopped' || state === 'error') && (
                  <button className="container-panel-btn container-panel-btn-primary" onClick={handleStart} disabled={busy}>
                    Start
                  </button>
                )}
                {state === 'running' && (
                  <button className="container-panel-btn" onClick={handleStop} disabled={busy}>
                    Stop
                  </button>
                )}
                {(state === 'running' || state === 'stopped' || state === 'error') && (
                  <button className="container-panel-btn" onClick={handleRebuild} disabled={busy}>
                    Rebuild
                  </button>
                )}
                <button className="container-panel-btn" onClick={() => setShowEditor(true)}>
                  Configure
                </button>
                {logs.length > 0 && (
                  <button className="container-panel-btn" onClick={() => window.api.clipboard.writeText(logs.join('\n'))}>
                    Copy Log
                  </button>
                )}
              </div>
            </div>

            {debugMode && showLogs && logs.length > 0 && (
              <div className="container-panel-logs-section">
                <div className="container-panel-logs-header">
                  <span>Build Log</span>
                  <button className="container-panel-logs-close" onClick={() => setShowLogs(false)}>x</button>
                </div>
                <div className="container-panel-logs" ref={logRef}>
                  {logs.map((line, i) => (
                    <div key={i} className="container-panel-log-line">{line}</div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {showEditor && (
        <div className="container-editor-overlay" onClick={() => setShowEditor(false)}>
          <div className="container-editor-modal" onClick={(e) => e.stopPropagation()}>
            <DevcontainerEditor projectPath={projectPath} onClose={() => { setShowEditor(false); refresh() }} />
          </div>
        </div>
      )}
    </>
  )
}
