import { useEffect, useState } from 'react'
import './TitleBar.css'

export function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const platform = window.api.window.platform

  useEffect(() => {
    window.api.window.isMaximized().then(setMaximized)
    window.api.window.onMaximizeChange(setMaximized)
  }, [])

  return (
    <div className="titlebar" data-platform={platform}>
      <div className="titlebar-drag">
        <span className="titlebar-title">ClaudeTerm</span>
      </div>
      {platform === 'win32' && (
        <div className="titlebar-controls">
          <button className="titlebar-btn" onClick={() => window.api.window.minimize()}>
            &#x2014;
          </button>
          <button className="titlebar-btn" onClick={() => window.api.window.maximize()}>
            {maximized ? '\u274F' : '\u25A1'}
          </button>
          <button className="titlebar-btn titlebar-btn-close" onClick={() => window.api.window.close()}>
            \u2715
          </button>
        </div>
      )}
    </div>
  )
}
