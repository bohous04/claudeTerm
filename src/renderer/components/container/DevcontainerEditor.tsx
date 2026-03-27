import { useState, useEffect, useCallback } from 'react'
import type { DevcontainerConfig } from '../../../preload/types'
import './DevcontainerEditor.css'

const IMAGE_OPTIONS = [
  { label: 'Node 18', value: 'mcr.microsoft.com/devcontainers/javascript-node:18' },
  { label: 'Node 20', value: 'mcr.microsoft.com/devcontainers/javascript-node:20' },
  { label: 'Node 22', value: 'mcr.microsoft.com/devcontainers/javascript-node:22' },
  { label: 'Python 3.11', value: 'mcr.microsoft.com/devcontainers/python:3.11' },
  { label: 'Python 3.12', value: 'mcr.microsoft.com/devcontainers/python:3.12' },
  { label: 'Go 1.22', value: 'mcr.microsoft.com/devcontainers/go:1.22' },
  { label: 'Rust latest', value: 'mcr.microsoft.com/devcontainers/rust:latest' },
  { label: 'Ruby latest', value: 'mcr.microsoft.com/devcontainers/ruby:latest' },
  { label: 'Ubuntu base', value: 'mcr.microsoft.com/devcontainers/base:ubuntu' },
]

const FEATURE_OPTIONS = [
  { label: 'Docker-in-Docker', key: 'ghcr.io/devcontainers/features/docker-in-docker:2' },
  { label: 'Git', key: 'ghcr.io/devcontainers/features/git:1' },
  { label: 'GitHub CLI', key: 'ghcr.io/devcontainers/features/github-cli:1' },
  { label: 'AWS CLI', key: 'ghcr.io/devcontainers/features/aws-cli:1' },
  { label: 'Azure CLI', key: 'ghcr.io/devcontainers/features/azure-cli:1' },
]

interface Props {
  projectPath: string
  onClose?: () => void
}

export function DevcontainerEditor({ projectPath, onClose }: Props) {
  const [config, setConfig] = useState<DevcontainerConfig>({
    image: 'mcr.microsoft.com/devcontainers/base:ubuntu',
    features: {},
    forwardPorts: [],
    postCreateCommand: '',
    remoteEnv: {},
    customizations: { vscode: { extensions: [] } },
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [newPort, setNewPort] = useState('')
  const [newEnvKey, setNewEnvKey] = useState('')
  const [newEnvValue, setNewEnvValue] = useState('')

  useEffect(() => {
    loadConfig()
  }, [projectPath])

  const loadConfig = async () => {
    setLoading(true)
    try {
      const existing = await window.api.container.readConfig(projectPath)
      if (existing) {
        setConfig({
          ...existing,
          features: existing.features || {},
          forwardPorts: existing.forwardPorts || [],
          remoteEnv: existing.remoteEnv || {},
          customizations: existing.customizations || { vscode: { extensions: [] } },
        })
      }
    } catch {
      // Use defaults
    }
    setLoading(false)
  }

  const handleSave = useCallback(async () => {
    setSaving(true)
    try {
      await window.api.container.writeConfig(projectPath, config)
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    } finally {
      setSaving(false)
    }
  }, [projectPath, config])

  const handleSaveAndRebuild = useCallback(async () => {
    setSaving(true)
    try {
      await window.api.container.writeConfig(projectPath, config)
      await window.api.container.rebuild(projectPath)
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    } finally {
      setSaving(false)
    }
  }, [projectPath, config])

  const updateImage = (value: string) => {
    setConfig((prev) => ({ ...prev, image: value }))
  }

  const toggleFeature = (key: string) => {
    setConfig((prev) => {
      const features = { ...prev.features }
      if (features[key]) {
        delete features[key]
      } else {
        features[key] = true
      }
      return { ...prev, features }
    })
  }

  const addPort = () => {
    const port = parseInt(newPort, 10)
    if (!port || isNaN(port) || port < 1 || port > 65535) return
    if (config.forwardPorts.includes(port)) return
    setConfig((prev) => ({ ...prev, forwardPorts: [...prev.forwardPorts, port] }))
    setNewPort('')
  }

  const removePort = (port: number) => {
    setConfig((prev) => ({
      ...prev,
      forwardPorts: prev.forwardPorts.filter((p) => p !== port),
    }))
  }

  const addEnvVar = () => {
    if (!newEnvKey.trim()) return
    setConfig((prev) => ({
      ...prev,
      remoteEnv: { ...prev.remoteEnv, [newEnvKey.trim()]: newEnvValue },
    }))
    setNewEnvKey('')
    setNewEnvValue('')
  }

  const removeEnvVar = (key: string) => {
    setConfig((prev) => {
      const remoteEnv = { ...prev.remoteEnv }
      delete remoteEnv[key]
      return { ...prev, remoteEnv }
    })
  }

  const updateExtensions = (value: string) => {
    const extensions = value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    setConfig((prev) => ({
      ...prev,
      customizations: { vscode: { extensions } },
    }))
  }

  if (loading) {
    return <div className="devcontainer-editor"><span className="devcontainer-loading">Loading configuration...</span></div>
  }

  const extensionsStr = config.customizations?.vscode?.extensions?.join(', ') || ''

  return (
    <div className="devcontainer-editor">
      <div className="devcontainer-header">
        <span className="devcontainer-title">Dev Container Configuration</span>
        {saved && <span className="devcontainer-saved">Saved</span>}
        {onClose && (
          <button className="devcontainer-close-btn" onClick={onClose} title="Close">
            {'\u2715'}
          </button>
        )}
      </div>

      <div className="devcontainer-body">
        {/* Base Image */}
        <div className="devcontainer-section">
          <div className="devcontainer-section-header">Base Image</div>
          <div className="devcontainer-field">
            <select
              className="devcontainer-select"
              value={config.image}
              onChange={(e) => updateImage(e.target.value)}
            >
              {IMAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="devcontainer-hint">{config.image}</span>
          </div>
        </div>

        {/* Extra Tools */}
        <div className="devcontainer-section">
          <div className="devcontainer-section-header">Extra Tools</div>
          <div className="devcontainer-features">
            {FEATURE_OPTIONS.map((feat) => (
              <label key={feat.key} className="devcontainer-feature-label">
                <input
                  type="checkbox"
                  className="devcontainer-checkbox"
                  checked={!!config.features[feat.key]}
                  onChange={() => toggleFeature(feat.key)}
                />
                {feat.label}
              </label>
            ))}
          </div>
        </div>

        {/* Ports */}
        <div className="devcontainer-section">
          <div className="devcontainer-section-header">Forwarded Ports</div>
          <div className="devcontainer-field">
            {config.forwardPorts.length > 0 && (
              <div className="devcontainer-table">
                {config.forwardPorts.map((port) => (
                  <div key={port} className="devcontainer-table-row">
                    <span className="devcontainer-port-value">{port}</span>
                    <button
                      className="devcontainer-remove-btn"
                      onClick={() => removePort(port)}
                      title="Remove port"
                    >
                      {'\u2715'}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="devcontainer-add-row">
              <input
                type="number"
                className="devcontainer-input devcontainer-input-port"
                placeholder="Port"
                min={1}
                max={65535}
                value={newPort}
                onChange={(e) => setNewPort(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addPort()}
              />
              <button className="devcontainer-add-btn" onClick={addPort}>
                Add
              </button>
            </div>
          </div>
        </div>

        {/* Startup Command */}
        <div className="devcontainer-section">
          <div className="devcontainer-section-header">Startup Command</div>
          <div className="devcontainer-field">
            <input
              type="text"
              className="devcontainer-input"
              placeholder="e.g. npm install"
              value={config.postCreateCommand}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, postCreateCommand: e.target.value }))
              }
            />
          </div>
        </div>

        {/* Environment Variables */}
        <div className="devcontainer-section">
          <div className="devcontainer-section-header">Environment Variables</div>
          <div className="devcontainer-field">
            {Object.keys(config.remoteEnv).length > 0 && (
              <div className="devcontainer-table">
                {Object.entries(config.remoteEnv).map(([key, value]) => (
                  <div key={key} className="devcontainer-table-row">
                    <span className="devcontainer-env-key">{key}</span>
                    <span className="devcontainer-env-sep">=</span>
                    <span className="devcontainer-env-value">{value}</span>
                    <button
                      className="devcontainer-remove-btn"
                      onClick={() => removeEnvVar(key)}
                      title="Remove variable"
                    >
                      {'\u2715'}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="devcontainer-add-row">
              <input
                type="text"
                className="devcontainer-input devcontainer-input-env-key"
                placeholder="KEY"
                value={newEnvKey}
                onChange={(e) => setNewEnvKey(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addEnvVar()}
              />
              <input
                type="text"
                className="devcontainer-input devcontainer-input-env-value"
                placeholder="value"
                value={newEnvValue}
                onChange={(e) => setNewEnvValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addEnvVar()}
              />
              <button className="devcontainer-add-btn" onClick={addEnvVar}>
                Add
              </button>
            </div>
          </div>
        </div>

        {/* VS Code Extensions */}
        <div className="devcontainer-section">
          <div className="devcontainer-section-header">VS Code Extensions</div>
          <div className="devcontainer-field">
            <input
              type="text"
              className="devcontainer-input"
              placeholder="ext.id1, ext.id2, ..."
              value={extensionsStr}
              onChange={(e) => updateExtensions(e.target.value)}
            />
            <span className="devcontainer-hint">Comma-separated extension IDs</span>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="devcontainer-actions">
        <button
          className="devcontainer-btn devcontainer-btn-primary"
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button
          className="devcontainer-btn devcontainer-btn-accent"
          onClick={handleSaveAndRebuild}
          disabled={saving}
        >
          {saving ? 'Saving...' : 'Save & Rebuild'}
        </button>
      </div>
    </div>
  )
}
