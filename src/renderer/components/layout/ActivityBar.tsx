import { useLayoutStore, SidebarPanel } from '../../stores/layout-store'
import './ActivityBar.css'

interface ActivityItem {
  id: SidebarPanel
  icon: string
  label: string
  position?: 'bottom'
}

const items: ActivityItem[] = [
  { id: 'repos', icon: '\uD83D\uDCE6', label: 'Repositories' },
  { id: 'files', icon: '\uD83D\uDCC1', label: 'File Explorer' },
  { id: 'git', icon: '\uD83D\uDD00', label: 'Git Changes' },
  { id: 'skills', icon: '\uD83E\uDDE9', label: 'Skills & MCPs' },
  { id: 'settings', icon: '\u2699\uFE0F', label: 'Settings', position: 'bottom' }
]

export function ActivityBar() {
  const { activePanel, sidebarVisible, togglePanel } = useLayoutStore()

  const topItems = items.filter((i) => i.position !== 'bottom')
  const bottomItems = items.filter((i) => i.position === 'bottom')

  const renderItem = (item: ActivityItem) => (
    <button
      key={item.id}
      className={`activity-item ${activePanel === item.id && sidebarVisible ? 'active' : ''}`}
      onClick={() => togglePanel(item.id)}
      title={item.label}
    >
      <span className="activity-icon">{item.icon}</span>
    </button>
  )

  return (
    <div className="activity-bar">
      <div className="activity-top">{topItems.map(renderItem)}</div>
      <div className="activity-bottom">{bottomItems.map(renderItem)}</div>
    </div>
  )
}
