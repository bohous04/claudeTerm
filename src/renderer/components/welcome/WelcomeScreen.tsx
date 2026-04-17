import { useState, useEffect } from 'react'
import { useProjectStore } from '../../stores/project-store'
import { useLayoutStore } from '../../stores/layout-store'
import { useUpdaterStore, selectIsUpdateReady, selectDownloadedVersion } from '../../stores/updater-store'
import logoUrl from '../../assets/logo.png'
import './WelcomeScreen.css'

interface RecentProject {
  path: string
  name: string
  lastUsed: number
}

export function WelcomeScreen() {
  const setCurrentProject = useProjectStore((s) => s.setCurrentProject)
  const setActivePanel = useLayoutStore((s) => s.setActivePanel)
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>([])

  useEffect(() => {
    // Load recent projects from last-used data
    window.api.repo.getReposDir().then(async (reposDir) => {
      try {
        const config = await window.api.config.load()
        // Try to get last-used times
        const localRepos = await window.api.repo.getLocal()
        const recent: RecentProject[] = localRepos
          .filter((r) => r.isCloned && r.localPath && r.lastUsed)
          .map((r) => ({
            path: r.localPath!,
            name: r.name,
            lastUsed: r.lastUsed!
          }))
          .sort((a, b) => b.lastUsed - a.lastUsed)
          .slice(0, 8)
        setRecentProjects(recent)
      } catch {
        // No recent projects
      }
    })
  }, [])

  const handleOpenFolder = async () => {
    const folder = await window.api.file.openFolder()
    if (folder) {
      setCurrentProject(folder)
      setActivePanel('files')
    }
  }

  const handleOpenRecent = (path: string) => {
    setCurrentProject(path)
    setActivePanel('files')
    window.api.repo.updateLastUsed(path)
  }

  const showUpdateBanner = useUpdaterStore(selectIsUpdateReady)
  const updateVersion = useUpdaterStore(selectDownloadedVersion)
  const dismissToast = useUpdaterStore((s) => s.dismissToast)

  const handleInstall = async () => {
    const res = await window.api.updater.installAndRestart({ force: false })
    if ('confirmNeeded' in res) {
      window.dispatchEvent(new CustomEvent('updater:confirm-needed', { detail: res.confirmNeeded }))
    }
  }

  function formatRelativeTime(timestamp: number): string {
    const diff = Date.now() - timestamp
    const mins = Math.floor(diff / 60000)
    const hrs = Math.floor(mins / 60)
    const days = Math.floor(hrs / 24)
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins}m ago`
    if (hrs < 24) return `${hrs}h ago`
    if (days < 7) return `${days}d ago`
    return `${Math.floor(days / 7)}w ago`
  }

  return (
    <div className="welcome-screen">
      <div className="welcome-content">
        {showUpdateBanner && updateVersion && (
          <div className="welcome-update-banner" role="status">
            <span className="welcome-update-banner-icon" aria-hidden="true">✦</span>
            <span className="welcome-update-banner-text">
              ClaudeTerm {updateVersion} is ready to install.
            </span>
            <div className="welcome-update-banner-actions">
              <button
                type="button"
                className="welcome-update-banner-secondary"
                onClick={() => dismissToast(updateVersion)}
              >
                Later
              </button>
              <button
                type="button"
                className="welcome-update-banner-primary"
                onClick={handleInstall}
              >
                Install & Restart
              </button>
            </div>
          </div>
        )}
        <div className="welcome-logo">
          <img src={logoUrl} width="48" height="48" alt="ClaudeTerm" />
        </div>
        <h1 className="welcome-title">ClaudeTerm</h1>
        <p className="welcome-subtitle">Terminal for Claude Code with dev containers</p>

        <div className="welcome-actions">
          <button className="welcome-btn welcome-btn-primary" onClick={handleOpenFolder}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
            </svg>
            Open Folder
          </button>
          <button className="welcome-btn" onClick={() => setActivePanel('repos')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
            </svg>
            Browse Repositories
          </button>
        </div>

        {recentProjects.length > 0 && (
          <div className="welcome-recent">
            <h2 className="welcome-recent-title">Recent Projects</h2>
            <div className="welcome-recent-list">
              {recentProjects.map((proj) => (
                <button
                  key={proj.path}
                  className="welcome-recent-item"
                  onClick={() => handleOpenRecent(proj.path)}
                  title={proj.path}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                  </svg>
                  <div className="welcome-recent-item-info">
                    <span className="welcome-recent-item-name">{proj.name}</span>
                    <span className="welcome-recent-item-path">{proj.path}</span>
                  </div>
                  <span className="welcome-recent-item-time">{formatRelativeTime(proj.lastUsed)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="welcome-shortcuts">
          <span className="welcome-shortcut">Cmd+B</span> Toggle sidebar
          <span className="welcome-shortcut-sep" />
          <span className="welcome-shortcut">Cmd+N</span> New terminal
          <span className="welcome-shortcut-sep" />
          <span className="welcome-shortcut">Cmd+Shift+E</span> Explorer
        </div>
      </div>
    </div>
  )
}
