import { useCallback, useMemo, useState } from 'react'
import { marked } from 'marked'
import { useUpdaterStore } from '../../stores/updater-store'
import './UpdatesSettings.css'

function relativeMinutes(ms: number): string {
  const diff = Math.max(0, Date.now() - ms)
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins === 1) return '1 minute ago'
  if (mins < 60) return `${mins} minutes ago`
  const hours = Math.floor(mins / 60)
  if (hours === 1) return '1 hour ago'
  return `${hours} hours ago`
}

export function UpdatesSettings() {
  const state = useUpdaterStore((s) => s.state)
  const currentVersion = useUpdaterStore((s) => s.currentVersion)
  const autoCheckEnabled = useUpdaterStore((s) => s.autoCheckEnabled)
  const setAutoCheck = useUpdaterStore((s) => s.setAutoCheck)
  const [showNotes, setShowNotes] = useState(false)

  const notesHtml = useMemo(() => {
    const notes =
      state.kind === 'available' || state.kind === 'downloaded'
        ? state.releaseNotes
        : ''
    return notes ? (marked.parse(notes) as string) : ''
  }, [state])

  const handleCheck = useCallback(() => { void window.api.updater.checkNow() }, [])

  const handleInstall = useCallback(async () => {
    const res = await window.api.updater.installAndRestart({ force: false })
    if ('confirmNeeded' in res) {
      window.dispatchEvent(new CustomEvent('updater:confirm-needed', { detail: res.confirmNeeded }))
    }
  }, [])

  const toggleAuto = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const enabled = e.target.checked
    setAutoCheck(enabled)
    await window.api.updater.setSettings({ autoCheckEnabled: enabled })
  }, [setAutoCheck])

  const handleReleasesPage = useCallback(() => {
    void window.api.updater.openReleasesPage()
  }, [])

  let statusLine: React.ReactNode = null
  let extra: React.ReactNode = null

  switch (state.kind) {
    case 'idle':
      statusLine = <><span className="updates-dot updates-dot-neutral" /> Not yet checked</>
      break
    case 'checking':
      statusLine = <><span className="updates-dot updates-dot-neutral" /> Checking…</>
      break
    case 'up-to-date':
      statusLine = <><span className="updates-dot updates-dot-ok" /> Up to date (checked {relativeMinutes(state.checkedAt)})</>
      break
    case 'available':
      statusLine = <><span className="updates-dot updates-dot-accent" /> Update available: {state.version}</>
      break
    case 'downloading':
      statusLine = (
        <>
          <span className="updates-dot updates-dot-accent" /> Downloading {state.version} — {state.percent.toFixed(0)}% ({(state.bytesPerSecond / 1_048_576).toFixed(1)} MB/s)
          <div className="updates-progress">
            <div className="updates-progress-bar" style={{ width: `${state.percent}%` }} />
          </div>
        </>
      )
      break
    case 'downloaded':
      statusLine = <><span className="updates-dot updates-dot-accent" /> Update ready: {state.version}</>
      extra = (
        <div className="updates-actions">
          <button type="button" className="updates-primary" onClick={handleInstall}>
            Install & Restart
          </button>
          {notesHtml && (
            <button
              type="button"
              className="updates-secondary"
              onClick={() => setShowNotes((v) => !v)}
            >
              {showNotes ? 'Hide release notes' : 'Release notes'}
            </button>
          )}
        </div>
      )
      break
    case 'error':
      statusLine = <><span className="updates-dot updates-dot-error" /> {state.message}</>
      extra = (
        <div className="updates-actions">
          <button type="button" className="updates-secondary" onClick={handleCheck}>
            Retry
          </button>
          {state.stage === 'install' && (
            <button type="button" className="updates-secondary" onClick={handleReleasesPage}>
              Open releases page
            </button>
          )}
        </div>
      )
      break
  }

  return (
    <section className="updates-section">
      <h3 className="updates-heading">Updates</h3>
      <div className="updates-row">
        <span className="updates-label">Current version</span>
        <span className="updates-value">{currentVersion}</span>
      </div>
      <div className="updates-row updates-status-row">
        <span className="updates-label">Status</span>
        <span className="updates-value">{statusLine}</span>
      </div>
      {extra}
      {state.kind !== 'downloading' && state.kind !== 'checking' && (
        <div className="updates-actions">
          <button type="button" className="updates-secondary" onClick={handleCheck}>
            Check for updates
          </button>
        </div>
      )}
      {showNotes && notesHtml && (
        <div
          className="updates-notes"
          dangerouslySetInnerHTML={{ __html: notesHtml }}
        />
      )}
      <label className="updates-toggle">
        <input type="checkbox" checked={autoCheckEnabled} onChange={toggleAuto} />
        Check for updates automatically every 4 hours
      </label>
    </section>
  )
}
