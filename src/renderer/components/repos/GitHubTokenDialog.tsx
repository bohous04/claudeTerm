import { useState } from 'react'
import { useRepoStore } from '../../stores/repo-store'
import './GitHubTokenDialog.css'

interface GitHubTokenDialogProps {
  onClose: () => void
}

export function GitHubTokenDialog({ onClose }: GitHubTokenDialogProps) {
  const [token, setToken] = useState('')
  const setGithubToken = useRepoStore((s) => s.setGithubToken)

  const handleSave = async () => {
    if (token.trim()) {
      setGithubToken(token.trim())
      await window.api.config.set('githubToken', token.trim())
      onClose()
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSave()
    if (e.key === 'Escape') onClose()
  }

  return (
    <div className="token-dialog-overlay" onClick={onClose}>
      <div className="token-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="token-dialog-title">GitHub Token</div>
        <p className="token-dialog-desc">
          Enter a GitHub personal access token to discover your repositories.
        </p>
        <input
          className="token-dialog-input"
          type="password"
          placeholder="ghp_..."
          value={token}
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={handleKeyDown}
          autoFocus
        />
        <div className="token-dialog-actions">
          <button className="token-dialog-cancel" onClick={onClose}>
            Cancel
          </button>
          <button
            className="token-dialog-save"
            onClick={handleSave}
            disabled={!token.trim()}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
