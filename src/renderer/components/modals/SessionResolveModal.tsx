import { useState } from 'react'
import './SessionResolveModal.css'

type ResolveAction = 'merge' | 'rebase' | 'discard' | 'stash' | 'keep'

interface Props {
  sessionName: string
  branch: string
  aheadCount: number
  onResolve: (action: ResolveAction) => void
}

export function SessionResolveModal({ sessionName, branch, aheadCount, onResolve }: Props) {
  const [confirming, setConfirming] = useState(false)

  function handleOverlayClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget) onResolve('keep')
  }

  return (
    <div className="srm-overlay" onClick={handleOverlayClick}>
      <div className="srm-card" role="dialog" aria-modal="true">
        <div className="srm-header">
          <span className="srm-title">Session &ldquo;{sessionName}&rdquo; ended</span>
        </div>

        <div className="srm-body">
          <p className="srm-meta">
            Branch <code className="srm-branch">{branch}</code> has {aheadCount} commit
            {aheadCount !== 1 ? 's' : ''} ahead of main.
          </p>

          {confirming ? (
            <div className="srm-confirm-box">
              <p className="srm-confirm-text">
                This will delete all changes. Are you sure?
              </p>
              <div className="srm-confirm-actions">
                <button
                  className="srm-btn srm-btn--secondary"
                  onClick={() => setConfirming(false)}
                >
                  Cancel
                </button>
                <button
                  className="srm-btn srm-btn--danger"
                  onClick={() => onResolve('discard')}
                >
                  Discard
                </button>
              </div>
            </div>
          ) : (
            <div className="srm-actions">
              <button className="srm-btn srm-btn--primary" onClick={() => onResolve('merge')}>
                Merge
              </button>
              <button className="srm-btn srm-btn--primary" onClick={() => onResolve('rebase')}>
                Rebase
              </button>
              <button
                className="srm-btn srm-btn--danger-outline"
                onClick={() => setConfirming(true)}
              >
                Discard
              </button>
              <button className="srm-btn srm-btn--secondary" onClick={() => onResolve('stash')}>
                Stash
              </button>
              <button className="srm-btn srm-btn--secondary" onClick={() => onResolve('keep')}>
                Keep
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
