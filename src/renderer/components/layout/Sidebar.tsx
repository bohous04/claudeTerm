import { useLayoutStore } from '../../stores/layout-store'
import { FileExplorer } from '../explorer/FileExplorer'
import { GitPanel } from '../git/GitPanel'
import './Sidebar.css'

const panelTitles: Record<string, string> = {
  repos: 'Repositories',
  files: 'Explorer',
  git: 'Source Control',
  skills: 'Skills & MCPs',
  settings: 'Settings'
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
        {activePanel === 'files' ? (
          <FileExplorer />
        ) : activePanel === 'git' ? (
          <GitPanel />
        ) : (
          <div className="sidebar-placeholder">
            {activePanel === 'repos' && <ReposPlaceholder />}
            {activePanel === 'skills' && <span className="sidebar-empty">Skills & MCP sync</span>}
            {activePanel === 'settings' && <span className="sidebar-empty">Settings dashboard</span>}
          </div>
        )}
      </div>
    </div>
  )
}

function ReposPlaceholder() {
  return (
    <div className="repos-placeholder">
      <div className="sidebar-empty">No repositories configured</div>
      <button className="sidebar-action-btn">+ Add Repository</button>
    </div>
  )
}
