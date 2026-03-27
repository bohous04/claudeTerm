import { useState, useEffect } from 'react'
import './DockerPrompt.css'

interface Props {
  projectName: string
  projectPath: string
  hasConfig: boolean
  onStartContainer: () => Promise<void>
  onSkip: () => void
  onAutoGenerate: () => Promise<void>
}

export function DockerPrompt({ projectName, projectPath, hasConfig, onStartContainer, onSkip, onAutoGenerate }: Props) {
  const [busy, setBusy] = useState(false)
  const [action, setAction] = useState<string | null>(null)
  const [dockerRunning, setDockerRunning] = useState<boolean | null>(null)
  const [dockerVersion, setDockerVersion] = useState<string | null>(null)

  useEffect(() => {
    window.api.container.checkDocker().then((status) => {
      setDockerRunning(status.running)
      setDockerVersion(status.version)
    })
    // Re-check every 3 seconds in case user starts Docker
    const interval = setInterval(() => {
      window.api.container.checkDocker().then((status) => {
        setDockerRunning(status.running)
        setDockerVersion(status.version)
      })
    }, 3000)
    return () => clearInterval(interval)
  }, [])

  const handleStart = async () => {
    setBusy(true)
    setAction('Starting container...')
    try {
      await onStartContainer()
    } catch {
      setAction(null)
      setBusy(false)
    }
  }

  const handleGenerate = async () => {
    setBusy(true)
    setAction('Detecting project and generating config...')
    try {
      await onAutoGenerate()
      setAction('Starting container...')
      await onStartContainer()
    } catch {
      setAction(null)
      setBusy(false)
    }
  }

  const containerDisabled = dockerRunning === false

  return (
    <div className="docker-prompt">
      <div className="docker-prompt-card">
        <div className="docker-prompt-icon">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="7" width="20" height="14" rx="2" ry="2"/>
            <path d="M16 3h-8l-2 4h12z"/>
            <line x1="6" y1="11" x2="6" y2="11.01"/>
            <line x1="10" y1="11" x2="10" y2="11.01"/>
            <line x1="14" y1="11" x2="14" y2="11.01"/>
            <line x1="18" y1="11" x2="18" y2="11.01"/>
            <line x1="6" y1="15" x2="6" y2="15.01"/>
            <line x1="10" y1="15" x2="10" y2="15.01"/>
            <line x1="14" y1="15" x2="14" y2="15.01"/>
          </svg>
        </div>

        <h2 className="docker-prompt-title">Start Dev Container?</h2>
        <p className="docker-prompt-project">{projectName}</p>
        <p className="docker-prompt-desc">
          Run Claude Code in an isolated container for safe execution. Your files are mounted inside the container.
        </p>

        {/* Docker status */}
        {dockerRunning === null && (
          <div className="docker-prompt-docker-status docker-prompt-docker-checking">
            <span className="docker-prompt-spinner" />
            Checking Docker...
          </div>
        )}
        {dockerRunning === true && (
          <div className="docker-prompt-docker-status docker-prompt-docker-ok">
            <span className="docker-prompt-docker-dot" style={{ backgroundColor: '#5cb85c' }} />
            Docker running {dockerVersion && <span className="docker-prompt-docker-version">v{dockerVersion}</span>}
          </div>
        )}
        {dockerRunning === false && (
          <div className="docker-prompt-docker-status docker-prompt-docker-warn">
            <span className="docker-prompt-docker-dot" style={{ backgroundColor: '#d9534f' }} />
            Docker is not running
            <span className="docker-prompt-docker-hint">Start Docker Desktop to enable containers</span>
          </div>
        )}

        {action && (
          <div className="docker-prompt-status">
            <span className="docker-prompt-spinner" />
            {action}
          </div>
        )}

        {!busy && (
          <div className="docker-prompt-actions">
            {hasConfig ? (
              <button
                className="docker-prompt-btn docker-prompt-btn-primary"
                onClick={handleStart}
                disabled={containerDisabled}
                title={containerDisabled ? 'Docker is not running' : ''}
              >
                Start Container
              </button>
            ) : (
              <button
                className="docker-prompt-btn docker-prompt-btn-primary"
                onClick={handleGenerate}
                disabled={containerDisabled}
                title={containerDisabled ? 'Docker is not running' : ''}
              >
                Auto-detect & Start
              </button>
            )}
            <button className="docker-prompt-btn" onClick={onSkip}>
              Skip - Use Host
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
