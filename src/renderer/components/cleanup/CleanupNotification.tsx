import { useState, useEffect, useCallback } from 'react'
import type { CleanupCandidate } from '../../../preload/types'
import './CleanupNotification.css'

interface AutoCleanedRepo {
  name: string
  id: string
}

export function CleanupNotification() {
  const [candidates, setCandidates] = useState<CleanupCandidate[]>([])
  const [autoCleaned, setAutoCleaned] = useState<AutoCleanedRepo[]>([])
  const [dismissed, setDismissed] = useState(false)
  const [processing, setProcessing] = useState<Set<string>>(new Set())

  useEffect(() => {
    window.api.cleanup.onNotify((incoming) => {
      // Separate clean repos (auto-delete) from repos with changes or skipped
      const withChangesOrSkipped: CleanupCandidate[] = []
      const cleanRepos: CleanupCandidate[] = []

      for (const candidate of incoming) {
        if (candidate.skippedReason) {
          withChangesOrSkipped.push(candidate)
        } else if (candidate.hasChanges) {
          withChangesOrSkipped.push(candidate)
        } else {
          cleanRepos.push(candidate)
        }
      }

      // Auto-delete clean repos silently
      for (const repo of cleanRepos) {
        window.api.cleanup.delete(repo.localPath).then(() => {
          setAutoCleaned((prev) => [
            ...prev,
            { name: repo.name, id: repo.localPath }
          ])
          // Auto-dismiss toast after 5 seconds
          setTimeout(() => {
            setAutoCleaned((prev) =>
              prev.filter((r) => r.id !== repo.localPath)
            )
          }, 5000)
        })
      }

      if (withChangesOrSkipped.length > 0) {
        setCandidates(withChangesOrSkipped)
        setDismissed(false)
      }
    })
  }, [])

  const markProcessing = useCallback((repoPath: string) => {
    setProcessing((prev) => new Set(prev).add(repoPath))
  }, [])

  const removeCandidate = useCallback((repoPath: string) => {
    setCandidates((prev) => prev.filter((c) => c.localPath !== repoPath))
    setProcessing((prev) => {
      const next = new Set(prev)
      next.delete(repoPath)
      return next
    })
  }, [])

  const handleKeep = useCallback(
    async (repoPath: string) => {
      markProcessing(repoPath)
      await window.api.cleanup.keep(repoPath)
      removeCandidate(repoPath)
    },
    [markProcessing, removeCandidate]
  )

  const handleDelete = useCallback(
    async (repoPath: string) => {
      markProcessing(repoPath)
      await window.api.cleanup.delete(repoPath)
      removeCandidate(repoPath)
    },
    [markProcessing, removeCandidate]
  )

  const handleCommitAndDelete = useCallback(
    async (repoPath: string) => {
      markProcessing(repoPath)
      await window.api.cleanup.commitAndDelete(repoPath)
      removeCandidate(repoPath)
    },
    [markProcessing, removeCandidate]
  )

  const handleSnooze = useCallback(
    async (repoPath: string) => {
      markProcessing(repoPath)
      await window.api.cleanup.snooze(repoPath, 3)
      removeCandidate(repoPath)
    },
    [markProcessing, removeCandidate]
  )

  const handleDismiss = useCallback(() => {
    setDismissed(true)
    setCandidates([])
  }, [])

  // Nothing to show
  if (dismissed && autoCleaned.length === 0) return null
  if (candidates.length === 0 && autoCleaned.length === 0) return null

  return (
    <div className="cleanup-overlay">
      {/* Auto-cleaned toasts */}
      {autoCleaned.map((repo) => (
        <div key={repo.id} className="cleanup-toast">
          <span className="cleanup-toast-icon">&#10003;</span>
          <span className="cleanup-toast-text">
            Cleaned: <span className="cleanup-toast-name">{repo.name}</span>
          </span>
        </div>
      ))}

      {/* Candidates panel */}
      {candidates.length > 0 && !dismissed && (
        <div className="cleanup-panel">
          <div className="cleanup-panel-header">
            <span className="cleanup-panel-title">
              Inactive Repos ({candidates.length})
            </span>
            <button
              className="cleanup-dismiss-btn"
              onClick={handleDismiss}
              title="Dismiss all"
            >
              &#x2715;
            </button>
          </div>
          <div className="cleanup-list">
            {candidates.map((candidate) => {
              const isProcessing = processing.has(candidate.localPath)
              const isSkipped = candidate.skippedReason === 'too_large'

              return (
                <div
                  key={candidate.localPath}
                  className={`cleanup-card ${isSkipped ? 'cleanup-card--skipped' : ''}`}
                >
                  <div className="cleanup-card-header">
                    <span className="cleanup-card-name" title={candidate.name}>
                      {candidate.name}
                    </span>
                    <span className="cleanup-card-days">
                      {candidate.daysSinceUse}d inactive
                    </span>
                  </div>

                  {isSkipped ? (
                    <span className="cleanup-skipped-reason">
                      Skipped: exceeds {candidate.sizeGB.toFixed(1)} GB limit
                    </span>
                  ) : (
                    <>
                      {candidate.hasChanges && (
                        <div className="cleanup-card-warning">
                          <span className="cleanup-card-warning-icon">&#9888;</span>
                          Uncommitted changes
                        </div>
                      )}

                      {candidate.changeSummary && (
                        <div
                          className="cleanup-card-summary"
                          title={candidate.changeSummary}
                        >
                          {candidate.changeSummary}
                        </div>
                      )}

                      <div className="cleanup-card-size">
                        {candidate.sizeGB < 0.01
                          ? '<0.01 GB'
                          : `${candidate.sizeGB.toFixed(2)} GB`}
                      </div>

                      <div className="cleanup-card-actions">
                        <button
                          className="cleanup-btn cleanup-btn--keep"
                          disabled={isProcessing}
                          onClick={() => handleKeep(candidate.localPath)}
                        >
                          Keep
                        </button>
                        {candidate.hasChanges && (
                          <button
                            className="cleanup-btn cleanup-btn--commit"
                            disabled={isProcessing}
                            onClick={() =>
                              handleCommitAndDelete(candidate.localPath)
                            }
                          >
                            Commit &amp; Delete
                          </button>
                        )}
                        <button
                          className="cleanup-btn cleanup-btn--delete"
                          disabled={isProcessing}
                          onClick={() => handleDelete(candidate.localPath)}
                        >
                          Delete{candidate.hasChanges ? ' Anyway' : ''}
                        </button>
                        <button
                          className="cleanup-btn cleanup-btn--snooze"
                          disabled={isProcessing}
                          onClick={() => handleSnooze(candidate.localPath)}
                        >
                          Snooze 3d
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
