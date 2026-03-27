import './StatusBar.css'

export function StatusBar() {
  return (
    <div className="statusbar">
      <div className="statusbar-left">
        <span className="statusbar-item">ClaudeTerm v0.1.0</span>
      </div>
      <div className="statusbar-right">
        <span className="statusbar-item">No project open</span>
      </div>
    </div>
  )
}
