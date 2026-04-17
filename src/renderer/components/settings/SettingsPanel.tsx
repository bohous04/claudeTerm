import { useState, useEffect, useCallback, useRef } from 'react'
import type { AppConfig } from '../../../preload/types'
import { UpdatesSettings } from '../updater/UpdatesSettings'
import './SettingsPanel.css'

export function SettingsPanel() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [savedKey, setSavedKey] = useState<string | null>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => {
    window.api.config.load().then((cfg) => {
      setConfig(cfg)
      setLoading(false)
    })
  }, [])

  const showSaved = useCallback((key: string) => {
    setSavedKey(key)
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    savedTimerRef.current = setTimeout(() => setSavedKey(null), 1500)
  }, [])

  const saveField = useCallback(
    async <K extends keyof AppConfig>(key: K, value: AppConfig[K]) => {
      if (!config) return
      const updated = { ...config, [key]: value }
      setConfig(updated)
      await window.api.config.save(updated)
      showSaved(key)
    },
    [config, showSaved]
  )

  const handleNumberBlur = useCallback(
    (key: keyof AppConfig, raw: string, fallback: number) => {
      const n = parseFloat(raw)
      saveField(key, isNaN(n) || n <= 0 ? fallback : n)
    },
    [saveField]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        ;(e.target as HTMLInputElement).blur()
      }
    },
    []
  )

  const [showToken, setShowToken] = useState(false)

  if (loading || !config) {
    return (
      <div className="settings-panel">
        <span className="settings-loading">Loading settings...</span>
      </div>
    )
  }

  return (
    <div className="settings-panel">
      {/* Repository Management */}
      <div className="settings-section">
        <div className="settings-section-header">Repository Management</div>

        <label className="settings-field">
          <span className="settings-label">
            Cleanup threshold (days)
            {savedKey === 'cleanupThresholdDays' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="number"
            className="settings-input settings-input-number"
            defaultValue={config.cleanupThresholdDays}
            min={1}
            onBlur={(e) =>
              handleNumberBlur('cleanupThresholdDays', e.target.value, 7)
            }
            onKeyDown={handleKeyDown}
          />
        </label>

        <label className="settings-field">
          <span className="settings-label">
            Max repo size (GB)
            {savedKey === 'maxRepoSizeGB' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="number"
            className="settings-input settings-input-number"
            defaultValue={config.maxRepoSizeGB}
            min={1}
            step={0.5}
            onBlur={(e) =>
              handleNumberBlur('maxRepoSizeGB', e.target.value, 5)
            }
            onKeyDown={handleKeyDown}
          />
        </label>

        <label className="settings-field">
          <span className="settings-label">
            Repos directory
            {savedKey === 'reposDirectory' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <div className="settings-input-row">
            <input
              type="text"
              className="settings-input"
              defaultValue={config.reposDirectory}
              onBlur={(e) => {
                if (e.target.value && e.target.value !== config.reposDirectory) {
                  saveField('reposDirectory', e.target.value)
                }
              }}
              onKeyDown={handleKeyDown}
            />
            <button
              className="settings-browse-btn"
              onClick={async () => {
                const folder = await window.api.file.openFolder()
                if (folder) {
                  saveField('reposDirectory', folder)
                }
              }}
            >
              Browse
            </button>
          </div>
        </label>
      </div>

      {/* GitHub Integration */}
      <div className="settings-section">
        <div className="settings-section-header">GitHub Integration</div>

        {!config.githubToken && (
          <div className="settings-tutorial">
            <div className="settings-tutorial-title">How to connect GitHub</div>
            <div className="settings-tutorial-steps">
              <div className="settings-tutorial-step">
                <span className="settings-tutorial-num">1</span>
                <div>
                  Open{' '}
                  <span className="settings-tutorial-link" onClick={() => window.open('https://github.com/settings/tokens/new', '_blank')}>
                    github.com/settings/tokens
                  </span>{' '}
                  and click <strong>Generate new token (classic)</strong>
                </div>
              </div>
              <div className="settings-tutorial-step">
                <span className="settings-tutorial-num">2</span>
                <div>
                  Set a name (e.g. "ClaudeTerm") and select these scopes:
                  <div className="settings-tutorial-scopes">
                    <code>repo</code> -- full access to repositories<br />
                    <code>read:org</code> -- read org membership
                  </div>
                </div>
              </div>
              <div className="settings-tutorial-step">
                <span className="settings-tutorial-num">3</span>
                <div>Click <strong>Generate token</strong>, copy it, and paste below</div>
              </div>
            </div>
          </div>
        )}

        <label className="settings-field">
          <span className="settings-label">
            GitHub token
            {savedKey === 'githubToken' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <div className="settings-input-row">
            <input
              type={showToken ? 'text' : 'password'}
              className="settings-input"
              defaultValue={config.githubToken}
              placeholder="ghp_..."
              onBlur={(e) => {
                if (e.target.value !== config.githubToken) {
                  saveField('githubToken', e.target.value)
                }
              }}
              onKeyDown={handleKeyDown}
            />
            <button
              className="settings-toggle-btn"
              onClick={() => setShowToken((s) => !s)}
            >
              {showToken ? 'Hide' : 'Show'}
            </button>
          </div>
          {!config.githubToken && (
            <span className="settings-hint">Stored locally, never shared beyond GitHub's API</span>
          )}
        </label>

        <label className="settings-field">
          <span className="settings-label">
            GitHub accounts / orgs
            {savedKey === 'githubAccounts' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="text"
            className="settings-input"
            defaultValue={config.githubAccounts.join(', ')}
            placeholder="user1, org2, ..."
            onBlur={(e) => {
              const accounts = e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
              saveField('githubAccounts', accounts)
            }}
            onKeyDown={handleKeyDown}
          />
        </label>
      </div>

      {/* Sync */}
      <div className="settings-section">
        <div className="settings-section-header">Sync</div>

        <label className="settings-field">
          <span className="settings-label">
            Sync repo URL
            {savedKey === 'syncRepoUrl' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="text"
            className="settings-input"
            defaultValue={config.syncRepoUrl}
            placeholder="https://github.com/user/sync-repo.git"
            onBlur={(e) => {
              if (e.target.value !== config.syncRepoUrl) {
                saveField('syncRepoUrl', e.target.value)
              }
            }}
            onKeyDown={handleKeyDown}
          />
        </label>

        <div className="settings-field settings-field-row">
          <span className="settings-label">
            Auto-sync
            {savedKey === 'autoSyncEnabled' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="checkbox"
            className="settings-checkbox"
            checked={config.autoSyncEnabled}
            onChange={(e) => saveField('autoSyncEnabled', e.target.checked)}
          />
        </div>

        {config.autoSyncEnabled && (
          <label className="settings-field">
            <span className="settings-label">
              Sync interval (minutes)
              {savedKey === 'autoSyncIntervalMinutes' && (
                <span className="settings-saved">Saved</span>
              )}
            </span>
            <input
              type="number"
              className="settings-input settings-input-number"
              defaultValue={config.autoSyncIntervalMinutes}
              min={5}
              onBlur={(e) =>
                handleNumberBlur(
                  'autoSyncIntervalMinutes',
                  e.target.value,
                  30
                )
              }
              onKeyDown={handleKeyDown}
            />
          </label>
        )}

        <div className="settings-field">
          <button className="settings-action-btn" onClick={() => {
            // Sync now: placeholder for pull + push logic
          }}>
            Sync Now
          </button>
        </div>

        <div className="settings-field">
          <button className="settings-action-btn settings-action-btn--secondary" onClick={async () => {
            await window.api.config.set('hiddenLocalItems', [])
            window.dispatchEvent(new CustomEvent('app-toast', { detail: 'Hidden local items reset' }))
          }}>
            Reset Hidden Local Items
          </button>
          <span className="settings-hint">Show all local Claude Code skills, hooks, and MCPs again</span>
        </div>
      </div>

      {/* Terminal */}
      <div className="settings-section">
        <div className="settings-section-header">Terminal</div>

        <label className="settings-field">
          <span className="settings-label">
            Default shell
            {savedKey === 'defaultShell' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="text"
            className="settings-input"
            defaultValue={config.defaultShell}
            onBlur={(e) => {
              if (e.target.value && e.target.value !== config.defaultShell) {
                saveField('defaultShell', e.target.value)
              }
            }}
            onKeyDown={handleKeyDown}
          />
        </label>

        <div className="settings-field settings-field-row">
          <span className="settings-label">
            Sound on complete
            {savedKey === 'soundOnComplete' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="checkbox"
            className="settings-checkbox"
            checked={config.soundOnComplete}
            onChange={(e) => saveField('soundOnComplete', e.target.checked)}
          />
        </div>
        <span className="settings-hint">Play a chime when Claude Code finishes</span>
      </div>

      {/* Advanced */}
      <div className="settings-section">
        <div className="settings-section-header">Advanced</div>

        <div className="settings-field settings-field-row">
          <span className="settings-label">
            Debug mode
            {savedKey === 'debugMode' && (
              <span className="settings-saved">Saved</span>
            )}
          </span>
          <input
            type="checkbox"
            className="settings-checkbox"
            checked={config.debugMode}
            onChange={(e) => saveField('debugMode', e.target.checked)}
          />
        </div>
        <span className="settings-hint">Shows container build logs and verbose output</span>
      </div>

      <UpdatesSettings />
    </div>
  )
}
