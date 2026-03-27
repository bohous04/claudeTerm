import { useEffect, useCallback } from 'react'
import { TitleBar } from './components/layout/TitleBar'
import { ActivityBar } from './components/layout/ActivityBar'
import { Sidebar } from './components/layout/Sidebar'
import { StatusBar } from './components/layout/StatusBar'
import { DockLayout } from './components/dock/DockLayout'
import { CleanupNotification } from './components/cleanup/CleanupNotification'
import { useLayoutStore } from './stores/layout-store'
import './App.css'

export function App() {
  const toggleSidebar = useLayoutStore((s) => s.toggleSidebar)
  const setActivePanel = useLayoutStore((s) => s.setActivePanel)

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey

      // Ctrl/Cmd+` : Toggle terminal focus (focus the terminal area)
      if (mod && e.key === '`') {
        e.preventDefault()
        const termEl = document.querySelector('.terminal-container') as HTMLElement | null
        if (termEl) {
          termEl.focus()
          // Also click into it to ensure xterm gets focus
          termEl.querySelector('textarea')?.focus()
        }
        return
      }

      // Ctrl/Cmd+B : Toggle sidebar
      if (mod && !e.shiftKey && e.key === 'b') {
        e.preventDefault()
        toggleSidebar()
        return
      }

      // Ctrl/Cmd+Shift+E : Switch to file explorer
      if (mod && e.shiftKey && e.key === 'E') {
        e.preventDefault()
        setActivePanel('files')
        return
      }

      // Ctrl/Cmd+Shift+G : Switch to git panel
      if (mod && e.shiftKey && e.key === 'G') {
        e.preventDefault()
        setActivePanel('git')
        return
      }

      // Ctrl/Cmd+N : New terminal
      if (mod && !e.shiftKey && e.key === 'n') {
        e.preventDefault()
        // Click the "+" button in the dock layout to add a terminal
        const addBtn = document.querySelector('.dock-tab-add[title="New terminal"]') as HTMLElement | null
        if (addBtn) {
          addBtn.click()
        }
        return
      }
    },
    [toggleSidebar, setActivePanel]
  )

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleKeyDown])

  return (
    <div className="app">
      <TitleBar />
      <div className="app-body">
        <ActivityBar />
        <Sidebar />
        <div className="main-content">
          <div className="main-content-area">
            <DockLayout />
          </div>
        </div>
      </div>
      <StatusBar />
      <CleanupNotification />
    </div>
  )
}
