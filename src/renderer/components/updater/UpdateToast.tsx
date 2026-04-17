import { useCallback, useState } from 'react'
import { useUpdaterStore, selectIsUpdateReady, selectDownloadedVersion } from '../../stores/updater-store'
import './UpdateToast.css'

export function UpdateToast() {
  const visible = useUpdaterStore(selectIsUpdateReady)
  const version = useUpdaterStore(selectDownloadedVersion)
  const dismissToast = useUpdaterStore((s) => s.dismissToast)
  const [busy, setBusy] = useState(false)

  const handleLater = useCallback(() => {
    if (version) dismissToast(version)
  }, [dismissToast, version])

  const handleInstall = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const res = await window.api.updater.installAndRestart({ force: false })
      if ('confirmNeeded' in res) {
        window.dispatchEvent(new CustomEvent('updater:confirm-needed', { detail: res.confirmNeeded }))
      }
    } catch (err) {
      console.error('[updater] install failed:', err)
    } finally {
      setBusy(false)
    }
  }, [busy])

  if (!visible || !version) return null

  return (
    <div className="update-toast" role="dialog" aria-live="polite" aria-label="Update ready">
      <div className="update-toast-accent" aria-hidden="true" />
      <div className="update-toast-body">
        <div className="update-toast-header">
          <span className="update-toast-title">Update ready</span>
          <button
            type="button"
            className="update-toast-close"
            aria-label="Dismiss"
            onClick={handleLater}
          >
            ✕
          </button>
        </div>
        <div className="update-toast-message">
          ClaudeTerm {version} is ready to install.
        </div>
        <div className="update-toast-actions">
          <button type="button" className="update-toast-secondary" onClick={handleLater}>
            Update later
          </button>
          <button
            type="button"
            className="update-toast-primary"
            onClick={handleInstall}
            disabled={busy}
            autoFocus
          >
            {busy ? 'Installing…' : 'Install'}
          </button>
        </div>
      </div>
    </div>
  )
}
