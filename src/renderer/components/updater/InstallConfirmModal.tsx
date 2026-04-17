import { useCallback, useEffect, useState } from 'react'
import { useUpdaterStore, selectDownloadedVersion } from '../../stores/updater-store'
import './InstallConfirmModal.css'

interface Active {
  containers: number
  terminals: number
}

export function InstallConfirmModal() {
  const [active, setActive] = useState<Active | null>(null)
  const [busy, setBusy] = useState(false)
  const version = useUpdaterStore(selectDownloadedVersion)

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<Active>).detail
      setActive(detail)
    }
    window.addEventListener('updater:confirm-needed', handler)
    return () => window.removeEventListener('updater:confirm-needed', handler)
  }, [])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActive(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  const cancel = useCallback(() => setActive(null), [])

  const confirm = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      await window.api.updater.installAndRestart({ force: true })
    } catch (err) {
      console.error('[updater] force install failed:', err)
    } finally {
      setBusy(false)
      setActive(null)
    }
  }, [busy])

  if (!active || !version) return null

  const lines: string[] = []
  if (active.containers > 0) {
    lines.push(`${active.containers} container${active.containers === 1 ? '' : 's'} running`)
  }
  if (active.terminals > 0) {
    lines.push(`${active.terminals} terminal session${active.terminals === 1 ? '' : 's'}`)
  }

  return (
    <div className="install-confirm-backdrop" role="presentation" onClick={cancel}>
      <div
        className="install-confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="install-confirm-title" className="install-confirm-title">
          Install ClaudeTerm {version}?
        </h2>
        <p className="install-confirm-body">You have active work:</p>
        <ul className="install-confirm-list">
          {lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <p className="install-confirm-warning">
          Containers will be stopped, terminals will end. Save any unsaved work first.
        </p>
        <div className="install-confirm-actions">
          <button type="button" onClick={cancel} className="install-confirm-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            className="install-confirm-primary"
            disabled={busy}
            autoFocus
          >
            {busy ? 'Installing…' : 'Install anyway'}
          </button>
        </div>
      </div>
    </div>
  )
}
