import { useEffect, useCallback, useState } from 'react'
import { TitleBar } from './components/layout/TitleBar'
import { ActivityBar } from './components/layout/ActivityBar'
import { Sidebar } from './components/layout/Sidebar'
import { StatusBar } from './components/layout/StatusBar'
import { DockLayout } from './components/dock/DockLayout'
import { WelcomeScreen } from './components/welcome/WelcomeScreen'
import { DockerPrompt } from './components/container/DockerPrompt'
import { CleanupNotification } from './components/cleanup/CleanupNotification'
import { UpdateToast } from './components/updater/UpdateToast'
import { InstallConfirmModal } from './components/updater/InstallConfirmModal'
import { useLayoutStore } from './stores/layout-store'
import { useProjectStore } from './stores/project-store'
import { useDockStore } from './stores/dock-store'
import { useUpdaterStore } from './stores/updater-store'
import './App.css'

type MainView = 'welcome' | 'docker-prompt' | 'workspace'

export function App() {
  const toggleSidebar = useLayoutStore((s) => s.toggleSidebar)
  const setActivePanel = useLayoutStore((s) => s.setActivePanel)
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)

  const [mainView, setMainView] = useState<MainView>('welcome')
  const [dockerHasConfig, setDockerHasConfig] = useState(false)
  const setDismissOverlay = useDockStore((s) => s.setDismissOverlay)
  const [toast, setToast] = useState<string | null>(null)

  const setUpdaterState = useUpdaterStore((s) => s.setState)
  const setCurrentVersion = useUpdaterStore((s) => s.setCurrentVersion)
  const setAutoCheck = useUpdaterStore((s) => s.setAutoCheck)
  const setError = useUpdaterStore((s) => s.setError)

  useEffect(() => {
    let mounted = true

    const hydrate = async () => {
      const [state, version, settings] = await Promise.all([
        window.api.updater.getState(),
        window.api.updater.getCurrentVersion(),
        window.api.updater.getSettings()
      ])
      if (!mounted) return
      setUpdaterState(state)
      setCurrentVersion(version)
      setAutoCheck(settings.autoCheckEnabled)
    }

    hydrate().catch((err) => console.error('[updater] hydrate failed:', err))

    const offState = window.api.updater.onStateChange((s) => setUpdaterState(s))
    const offError = window.api.updater.onError((e) => setError(e))

    return () => {
      mounted = false
      offState()
      offError()
    }
  }, [setUpdaterState, setCurrentVersion, setAutoCheck, setError])

  useEffect(() => {
    const handler = (_e: Event) => {
      const detail = (_e as CustomEvent).detail as string
      setToast(detail)
      setTimeout(() => setToast(null), 3000)
    }
    window.addEventListener('app-toast', handler)
    return () => window.removeEventListener('app-toast', handler)
  }, [])

  useEffect(() => {
    setDismissOverlay(() => setMainView('workspace'))
  }, [setDismissOverlay])

  // When project changes, show docker prompt
  useEffect(() => {
    if (!currentProjectPath) {
      setMainView('welcome')
      return
    }
    // Populate statuses map from Docker first, then check config + status in parallel
    window.api.container.listAll().catch(() => {}).then(() =>
      Promise.all([
        window.api.container.hasConfig(currentProjectPath),
        window.api.container.status(currentProjectPath),
      ] as const).then(([has, s]) => {
        setDockerHasConfig(has)
        if (s.state === 'running' && s.containerId) {
          setContainerId(s.containerId)
          setMainView('workspace')
        } else {
          setMainView('docker-prompt')
        }
      })
    ).catch(() => {
      setMainView('docker-prompt')
    })
  }, [currentProjectPath])

  const setContainerId = useProjectStore((s) => s.setContainerId)
  const containerId = useProjectStore((s) => s.containerId)

  // Sync mainView with container state — start from anywhere goes to workspace,
  // stop from anywhere shows docker prompt again
  useEffect(() => {
    if (containerId && mainView === 'docker-prompt') {
      // Brief delay so the checklist can show all steps completed before transitioning
      const timer = setTimeout(() => setMainView('workspace'), 1500)
      return () => clearTimeout(timer)
    } else if (!containerId && mainView === 'workspace' && currentProjectPath) {
      setMainView('docker-prompt')
    }
  }, [containerId, mainView, currentProjectPath])

  const handleDockerStart = async () => {
    if (!currentProjectPath) return
    // Auto-generate config if none exists
    const has = await window.api.container.hasConfig(currentProjectPath)
    if (!has) {
      await window.api.container.autoGenerate(currentProjectPath)
    }
    const cId = await window.api.container.start(currentProjectPath)
    setContainerId(cId)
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
        if (addBtn) {
          addBtn.click()
        } else {
          useDockStore.getState().openNewTerminal()
        }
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
      {toast && (
        <div className="app-toast" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
      <UpdateToast />
      <InstallConfirmModal />
    </div>
  )
}
