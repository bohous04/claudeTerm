import { useEffect, useCallback, useState } from 'react'
import { TitleBar } from './components/layout/TitleBar'
import { ActivityBar } from './components/layout/ActivityBar'
import { Sidebar } from './components/layout/Sidebar'
import { StatusBar } from './components/layout/StatusBar'
import { DockLayout } from './components/dock/DockLayout'
import { WelcomeScreen } from './components/welcome/WelcomeScreen'
import { DockerPrompt } from './components/container/DockerPrompt'
import { CleanupNotification } from './components/cleanup/CleanupNotification'
import { useLayoutStore } from './stores/layout-store'
import { useProjectStore } from './stores/project-store'
import { useDockStore } from './stores/dock-store'
import './App.css'

type MainView = 'welcome' | 'docker-prompt' | 'workspace'

export function App() {
  const toggleSidebar = useLayoutStore((s) => s.toggleSidebar)
  const setActivePanel = useLayoutStore((s) => s.setActivePanel)
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)

  const [mainView, setMainView] = useState<MainView>('welcome')
  const [dockerHasConfig, setDockerHasConfig] = useState(false)
  const setDismissOverlay = useDockStore((s) => s.setDismissOverlay)

  useEffect(() => {
    setDismissOverlay(() => setMainView('workspace'))
  }, [setDismissOverlay])

  // When project changes, show docker prompt
  useEffect(() => {
    if (!currentProjectPath) {
      setMainView('welcome')
      return
    }
    // Project just opened — check for container config
    window.api.container.hasConfig(currentProjectPath).then((has) => {
      setDockerHasConfig(has)
      // Check if container is already running
      window.api.container.status(currentProjectPath).then((s) => {
        if (s.state === 'running') {
          // Already running, go straight to workspace
          setMainView('workspace')
        } else {
          setMainView('docker-prompt')
        }
      })
    }).catch(() => {
      setMainView('docker-prompt')
    })
  }, [currentProjectPath])

  const handleDockerStart = async () => {
    if (!currentProjectPath) return
    await window.api.container.start(currentProjectPath)
    setMainView('workspace')
  }

  const handleDockerAutoGenerate = async () => {
    if (!currentProjectPath) return
    await window.api.container.autoGenerate(currentProjectPath)
    setDockerHasConfig(true)
  }

  const handleDockerSkip = () => {
    setMainView('workspace')
  }

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey

      if (mod && e.key === '`') {
        e.preventDefault()
        const ta = document.querySelector('.terminal-container .xterm-helper-textarea') as HTMLTextAreaElement | null
        ta?.focus()
        return
      }

      if (mod && !e.shiftKey && e.key === 'b') {
        e.preventDefault()
        toggleSidebar()
        return
      }

      if (mod && e.shiftKey && e.key === 'E') {
        e.preventDefault()
        setActivePanel('files')
        return
      }

      if (mod && e.shiftKey && e.key === 'G') {
        e.preventDefault()
        setActivePanel('git')
        return
      }

      if (mod && !e.shiftKey && e.key === 'n') {
        e.preventDefault()
        const addBtn = document.querySelector('.dock-tab-add[title="New terminal"]') as HTMLElement | null
        addBtn?.click()
        return
      }
    },
    [toggleSidebar, setActivePanel]
  )

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  const projectName = currentProjectPath?.split('/').pop() || ''

  return (
    <div className="app">
      <TitleBar />
      <div className="app-body">
        <ActivityBar />
        <Sidebar />
        <div className="main-content">
          <div className="main-content-area">
            {mainView === 'welcome' && <WelcomeScreen />}
            {currentProjectPath && (
              <>
                <DockLayout />
                {mainView === 'docker-prompt' && (
                  <div className="docker-prompt-overlay">
                    <DockerPrompt
                      projectName={projectName}
                      projectPath={currentProjectPath}
                      hasConfig={dockerHasConfig}
                      onStartContainer={handleDockerStart}
                      onSkip={handleDockerSkip}
                      onAutoGenerate={handleDockerAutoGenerate}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <StatusBar />
      <CleanupNotification />
    </div>
  )
}
