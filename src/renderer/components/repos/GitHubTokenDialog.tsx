import { useState } from 'react'
import { useRepoStore } from '../../stores/repo-store'
import './GitHubTokenDialog.css'

interface GitHubTokenDialogProps {
  onClose: () => void
}

export function GitHubTokenDialog({ onClose }: GitHubTokenDialogProps) {
  const [step, setStep] = useState<'token' | 'accounts'>('token')
  const [token, setToken] = useState('')
  const [accounts, setAccounts] = useState('')
  const setGithubToken = useRepoStore((s) => s.setGithubToken)

  const handleTokenNext = async () => {
    if (!token.trim()) return
    setGithubToken(token.trim())
    await window.api.config.set('githubToken', token.trim())
    setStep('accounts')
  }

  const handleFinish = async () => {
    const list = accounts
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (list.length > 0) {
      await window.api.config.set('githubAccounts', list)
    }
    onClose()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    if (e.key === 'Enter') {
      if (step === 'token') handleTokenNext()
      else handleFinish()
    }
  }

  return (
    <div className="token-dialog-overlay" onClick={onClose}>
      <div className="token-dialog" onClick={(e) => e.stopPropagation()}>
        {/* Step indicator */}
        <div className="token-dialog-steps">
          <div className={`token-dialog-step-dot ${step === 'token' ? 'active' : 'done'}`}>1</div>
          <div className="token-dialog-step-line" />
          <div className={`token-dialog-step-dot ${step === 'accounts' ? 'active' : ''}`}>2</div>
        </div>

        {step === 'token' && (
          <>
            <div className="token-dialog-title">GitHub Token</div>
            <p className="token-dialog-desc">
              Create a{' '}
              <span
                className="token-dialog-link"
                onClick={() => window.open('https://github.com/settings/tokens/new', '_blank')}
              >
                Personal Access Token
              </span>{' '}
              with <code>repo</code> and <code>read:org</code> scopes, then paste it here.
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
              <button className="token-dialog-cancel" onClick={onClose}>Cancel</button>
              <button
                className="token-dialog-save"
                onClick={handleTokenNext}
                disabled={!token.trim()}
              >
                Next
              </button>
            </div>
          </>
        )}

        {step === 'accounts' && (
          <>
            <div className="token-dialog-title">GitHub Accounts & Organizations</div>
            <p className="token-dialog-desc">
              Enter your GitHub username and any organizations you want to discover repos from. Separate multiple with commas.
            </p>
            <input
              className="token-dialog-input"
              type="text"
              placeholder="your-username, your-org, another-org"
              value={accounts}
              onChange={(e) => setAccounts(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
            />
            <p className="token-dialog-hint">
              Your personal repos are always included. Add org names to also see organization repos.
            </p>
            <div className="token-dialog-actions">
              <button className="token-dialog-cancel" onClick={() => setStep('token')}>Back</button>
              <button className="token-dialog-save" onClick={handleFinish}>
                {accounts.trim() ? 'Save & Fetch' : 'Skip'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
