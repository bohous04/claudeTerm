import { useState, useEffect, useRef, KeyboardEvent } from 'react'
import type { WorktreeSession } from '../../../preload/types'
import { timeAgo } from '../../utils'
import './SessionPickerModal.css'

const NAME_REGEX = /^[a-zA-Z0-9._-]+$/

interface Props {
  sessions: WorktreeSession[]
  onCreateNew: (name: string) => void
  onResume: (sessionId: string) => void
  onCancel: () => void
}

export function SessionPickerModal({ sessions, onCreateNew, onResume, onCancel }: Props) {
  const dormant = sessions.filter((s) => s.status === 'dormant')
  const existingNames = sessions.map((s) => s.name)

  const [showInput, setShowInput] = useState(dormant.length === 0)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (showInput) {
      inputRef.current?.focus()
    }
  }, [showInput])

  function generateName(): string {
    let i = 1
    while (existingNames.includes(`session-${i}`)) i++
    return `session-${i}`
  }

  function validate(value: string): string | null {
    if (!value.trim()) return null // empty = auto-generate
    if (!NAME_REGEX.test(value)) return 'Only letters, numbers, dots, hyphens and underscores'
    if (existingNames.includes(value)) return 'A session with this name already exists'
    return null
  }

  function handleSubmit() {
    const resolved = name.trim() || generateName()
    const err = validate(resolved)
    if (err) {
      setError(err)
      return
    }
    onCreateNew(resolved)
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      handleSubmit()
    } else if (e.key === 'Escape') {
      onCancel()
    }
  }

  function handleOverlayClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget) onCancel()
  }

  function handleNameChange(value: string) {
    setName(value)
    if (error) setError(validate(value))
  }

  return (
    <div className="spm-overlay" onClick={handleOverlayClick}>
      <div className="spm-card" role="dialog" aria-modal="true">
        <div className="spm-header">
          <span className="spm-title">
            {showInput ? 'New Session' : 'Resume a Session'}
          </span>
          <button className="spm-close" onClick={onCancel} title="Cancel">
            &#x2715;
          </button>
        </div>

        {!showInput && dormant.length > 0 && (
          <>
            <div className="spm-list">
              {dormant.map((s) => (
                <button
                  key={s.id}
                  className="spm-session-item"
                  onClick={() => onResume(s.id)}
                >
                  <span className="spm-session-name">{s.name}</span>
                  <span className="spm-session-meta">{timeAgo(s.createdAt)}</span>
                </button>
              ))}
            </div>
            <div className="spm-footer">
              <button className="spm-btn spm-btn--secondary" onClick={() => setShowInput(true)}>
                Create new session
              </button>
            </div>
          </>
        )}

        {showInput && (
          <div className="spm-form">
            <label className="spm-label" htmlFor="spm-name-input">
              What are you working on? <span className="spm-optional">(optional)</span>
            </label>
            <input
              id="spm-name-input"
              ref={inputRef}
              className={`spm-input${error ? ' spm-input--error' : ''}`}
              type="text"
              placeholder="fix-auth-bug (leave empty to auto-name)"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              onKeyDown={handleKeyDown}
              spellCheck={false}
            />
            {error && <span className="spm-error">{error}</span>}
            <div className="spm-form-actions">
              {dormant.length > 0 && (
                <button className="spm-btn spm-btn--ghost" onClick={() => setShowInput(false)}>
                  Back
                </button>
              )}
              <button className="spm-btn spm-btn--ghost" onClick={onCancel}>
                Cancel
              </button>
              <button className="spm-btn spm-btn--primary" onClick={handleSubmit}>
                Create &amp; Start
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
