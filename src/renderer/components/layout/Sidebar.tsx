import { useLayoutStore } from '../../stores/layout-store'
import { FileExplorer } from '../explorer/FileExplorer'
import { GitPanel } from '../git/GitPanel'
import { RepoPanel } from '../repos/RepoPanel'
import { ContainersPanel } from '../container/ContainersPanel'
import { SkillsPanel } from '../skills/SkillsPanel'
import { SettingsPanel } from '../settings/SettingsPanel'
import { CCSessionsPanel } from '../sidebar/CCSessionsPanel'
import './Sidebar.css'

const panelTitles: Record<string, string> = {
  repos: 'Repositories',
  files: 'Explorer',
  git: 'Source Control',
  containers: 'Containers',
  skills: 'Skills & MCPs',
  settings: 'Settings',
  sessions: 'Claude Code Sessions'
}

export function Sidebar() {
  const { activePanel, sidebarVisible, sidebarWidth } = useLayoutStore()

  if (!sidebarVisible) return null

  return (
    <div className="sidebar" style={{ width: sidebarWidth }}>
      <div className="sidebar-header">
        <span className="sidebar-title">{panelTitles[activePanel]}</span>
      </div>
      <div className="sidebar-content">
        {activePanel === 'repos' ? (
          <RepoPanel />
        ) : activePanel === 'files' ? (
          <FileExplorer />
        ) : activePanel === 'git' ? (
          <GitPanel />
        ) : activePanel === 'containers' ? (
          <ContainersPanel />
        ) : activePanel === 'skills' ? (
          <SkillsPanel />
        ) : activePanel === 'settings' ? (
          <SettingsPanel />
        ) : activePanel === 'sessions' ? (
          <CCSessionsPanel />
        ) : null}
      </div>
    </div>
  )
}
