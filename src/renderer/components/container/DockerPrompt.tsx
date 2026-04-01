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

interface Step {
  id: string
  label: string
  match: string
  state: 'pending' | 'active' | 'done'
}

// match = log substring that means this step has STARTED
const DEFAULT_STEPS: Omit<Step, 'state'>[] = [
  { id: 'container',  label: 'Starting container',      match: '__initial__' },
  { id: 'nodejs',     label: 'Installing Node.js',      match: 'Installing Node' },
  { id: 'claude',     label: 'Installing Claude Code',  match: 'Installing Claude Code' },
  { id: 'config',     label: 'Configuring environment',  match: 'credentials injected' },
]

// Extra matchers that skip/complete steps
const SKIP_MATCHERS = [
  { match: 'already installed', doneThrough: 'claude' },
  { match: 'Setup complete', doneThrough: 'config' },
]

// Default ETA for first run (seconds)
const DEFAULT_ETA = 120

export function DockerPrompt({ projectName, projectPath, hasConfig, onStartContainer, onSkip, onAutoGenerate }: Props) {
  const [busy, setBusy] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [lastDuration, setLastDuration] = useState<number | null>(null)
  const [dockerRunning, setDockerRunning] = useState<boolean | null>(null)
  const [dockerVersion, setDockerVersion] = useState<string | null>(null)
  const [startingDocker, setStartingDocker] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [steps, setSteps] = useState<Step[]>([])

  // Load previous duration for ETA
  useEffect(() => {
    window.api.config.get('containerSetupDuration').then((val: any) => {
      if (typeof val === 'number' && val > 0) setLastDuration(val)
    })
  }, [])

  useEffect(() => {
    // Only poll Docker status when not yet confirmed running
    if (dockerRunning === true) return
    window.api.container.checkDocker().then((status) => {
      setDockerRunning(status.running)
      setDockerVersion(status.version)
    })
    const interval = setInterval(() => {
      window.api.container.checkDocker().then((status) => {
        setDockerRunning(status.running)
        setDockerVersion(status.version)
      })
    }, 3000)
    return () => clearInterval(interval)
  }, [dockerRunning])

  // Detect container starting from sidebar — stop polling once busy
  useEffect(() => {
    if (busy) return
    const interval = setInterval(async () => {
      try {
        const s = await window.api.container.status(projectPath)
        if (s.state === 'starting') activateBusy()
      } catch { /* ignore */ }
    }, 2000)
    return () => clearInterval(interval)
  }, [projectPath, busy])

  // Map log messages to checklist steps
  useEffect(() => {
    return window.api.container.onLog((logProjectPath, log) => {
      if (logProjectPath !== projectPath) return
      const trimmed = log.trim()

      // Save duration for future ETA
      const durMatch = trimmed.match(/Setup complete in (\d+)s/)
      if (durMatch) {
        const dur = parseInt(durMatch[1], 10)
        window.api.config.set('containerSetupDuration', dur)
        setLastDuration(dur)
      }

      // Advance checklist: match = "this step has started"
      setSteps(prev => {
        const updated = [...prev]

        // Check skip matchers first (mark everything through a step as done)
        for (const skip of SKIP_MATCHERS) {
          if (!trimmed.includes(skip.match)) continue
          const throughIdx = updated.findIndex(s => s.id === skip.doneThrough)
          if (throughIdx === -1) continue
          for (let i = 0; i <= throughIdx; i++) updated[i] = { ...updated[i], state: 'done' }
          // Activate next step if exists
          if (throughIdx + 1 < updated.length && updated[throughIdx + 1].state === 'pending') {
            updated[throughIdx + 1] = { ...updated[throughIdx + 1], state: 'active' }
          }
          return updated
        }

        // Check regular step matchers (this step is now active, all before are done)
        for (const def of DEFAULT_STEPS) {
          if (def.match === '__initial__') continue
          if (!trimmed.includes(def.match)) continue
          const idx = updated.findIndex(s => s.id === def.id)
          if (idx === -1) continue
          for (let i = 0; i < idx; i++) updated[i] = { ...updated[i], state: 'done' }
          updated[idx] = { ...updated[idx], state: 'active' }
          return updated
        }

        return updated
      })
    })
  }, [projectPath])

  // Elapsed timer
  useEffect(() => {
    if (!busy) { setElapsed(0); return }
    const interval = setInterval(() => setElapsed(s => s + 1), 1000)
    return () => clearInterval(interval)
  }, [busy])

  useEffect(() => {
    if (dockerRunning === true && startingDocker) setStartingDocker(false)
  }, [dockerRunning, startingDocker])

  const activateBusy = () => {
    setBusy(true)
    setError(null)
    setSteps(
      DEFAULT_STEPS.filter(s => s.label).map((s, i) => ({
        ...s,
        state: i === 0 ? 'active' : 'pending'
      }))
    )
  }

  const handleStart = async () => {
    activateBusy()
    try {
      await onStartContainer()
    } catch (err: any) {
      const msg = err?.message || 'Failed to start container'
      setError(msg.includes('/') && msg.includes(':') ? 'Container failed to start — check config and try again' : msg)
      setBusy(false)
    }
  }

  const handleGenerate = async () => {
    activateBusy()
    try {
      await onAutoGenerate()
      await onStartContainer()
    } catch (err: any) {
      const msg = err?.message || 'Failed to start container'
      setError(msg.includes('/') && msg.includes(':') ? 'Container failed to start — check config and try again' : msg)
      setBusy(false)
    }
  }

  const handleStartDocker = async () => {
    setStartingDocker(true)
    try { await window.api.container.startDocker() } catch { setStartingDocker(false) }
  }

  const containerDisabled = dockerRunning === false
  const etaTotal = lastDuration || DEFAULT_ETA
  const etaRemaining = Math.max(0, etaTotal - elapsed)
  const etaMin = Math.floor(etaRemaining / 60)
  const etaSec = etaRemaining % 60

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

        {!busy && <h2 className="docker-prompt-title">Start Dev Container?</h2>}
        <p className="docker-prompt-project">{projectName}</p>
        {!busy && (
          <p className="docker-prompt-desc">
            Run Claude Code in an isolated container for safe execution. Your files are mounted inside the container.
          </p>
        )}

        {dockerRunning === null && (
          <div className="docker-prompt-docker-status docker-prompt-docker-checking">
            <span className="docker-prompt-spinner" />
            Checking Docker...
          </div>
        )}

        {dockerRunning === false && (
          <div className="docker-prompt-docker-status docker-prompt-docker-warn">
            {startingDocker ? (
              <>
                <span className="docker-prompt-spinner" />
                Starting Docker...
              </>
            ) : (
              <>
                <span className="docker-prompt-docker-dot" style={{ backgroundColor: '#d9534f' }} />
                Docker is not running
                <button className="docker-prompt-docker-start-btn" onClick={handleStartDocker}>
                  Start Docker
                </button>
              </>
            )}
          </div>
        )}

        {error && <div className="docker-prompt-error">{error}</div>}

        {busy && (
          <div className="docker-prompt-checklist">
            <h2 className="docker-prompt-title">Setting up container</h2>
            <div className="docker-prompt-steps">
              {steps.map((step) => (
                <div key={step.id} className={`docker-prompt-step docker-prompt-step--${step.state}`}>
                  <span className="docker-prompt-step-icon">
                    {step.state === 'done' && <span className="docker-prompt-check">&#10003;</span>}
                    {step.state === 'active' && <span className="docker-prompt-spinner" />}
                    {step.state === 'pending' && <span className="docker-prompt-circle" />}
                  </span>
                  <span className="docker-prompt-step-label">{step.label}</span>
                </div>
              ))}
            </div>
            <div className="docker-prompt-eta">
              {etaRemaining > 0
                ? `~${etaMin > 0 ? `${etaMin}m ` : ''}${etaSec}s remaining`
                : 'Almost done...'
              }
              <span className="docker-prompt-elapsed">
                {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
              </span>
            </div>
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
