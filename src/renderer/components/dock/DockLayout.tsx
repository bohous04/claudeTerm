import { useCallback, useRef, useState } from 'react'
// import { Allotment } from 'allotment'
// import 'allotment/dist/style.css'
import { TerminalComponent } from '../terminal/TerminalComponent'
import { MarkdownEditor } from '../editor/MarkdownEditor'
import { useTerminalStore } from '../../stores/terminal-store'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import './DockLayout.css'

let tabCounter = 0

interface TabInfo {
  id: string
  name: string
  type: 'terminal' | 'markdown'
  config: Record<string, string | undefined>
}

interface Pane {
  id: string
  tabs: TabInfo[]
  activeTabId: string
}

function getShellName(): string {
  const platform = window.api.window.platform
  if (platform === 'win32') return 'PowerShell'
  if (platform === 'darwin') return 'zsh'
  return 'bash'
}

function createTerminalTab(cwd?: string | null): TabInfo {
  tabCounter += 1
  const shellName = getShellName()
  return {
    id: `tab-${tabCounter}`,
    name: tabCounter === 1 ? 'Terminal' : `${shellName} ${tabCounter}`,
    type: 'terminal',
    config: { terminalId: `term-${tabCounter}`, cwd: cwd || undefined }
  }
}

export function DockLayout() {
  const addSession = useTerminalStore((s) => s.addSession)
  const removeSession = useTerminalStore((s) => s.removeSession)
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const setOpenMarkdownFile = useDockStore((s) => s.setOpenMarkdownFile)

  const initialTab = useRef(createTerminalTab())
  const [panes, setPanes] = useState<Pane[]>([
    { id: 'pane-1', tabs: [initialTab.current], activeTabId: initialTab.current.id }
  ])
  const [splitDirection, setSplitDirection] = useState<'horizontal' | 'vertical'>('horizontal')

  // Track initial terminal
  const initializedRef = useRef(false)
  if (!initializedRef.current) {
    initializedRef.current = true
    addSession(initialTab.current.config.terminalId!, initialTab.current.name)
  }

  // Register the openMarkdownFile function
  const openMarkdownFileRef = useRef((filePath: string) => {
    tabCounter += 1
    const fileName = filePath.split('/').pop() || 'untitled.md'
    const newTab: TabInfo = {
      id: `tab-${tabCounter}`,
      name: fileName,
      type: 'markdown',
      config: { filePath, editorId: `editor-${tabCounter}` }
    }
    setPanes((prev) => {
      const updated = [...prev]
      updated[0] = {
        ...updated[0],
        tabs: [...updated[0].tabs, newTab],
        activeTabId: newTab.id
      }
      return updated
    })
  })

  // Register with dock store
  const registeredRef = useRef(false)
  if (!registeredRef.current) {
    registeredRef.current = true
    setOpenMarkdownFile((filePath: string) => openMarkdownFileRef.current(filePath))
  }

  const handleAddTerminal = useCallback((paneIndex: number) => {
    const newTab = createTerminalTab(currentProjectPath)
    addSession(newTab.config.terminalId!, newTab.name)
    setPanes((prev) => {
      const updated = [...prev]
      updated[paneIndex] = {
        ...updated[paneIndex],
        tabs: [...updated[paneIndex].tabs, newTab],
        activeTabId: newTab.id
      }
      return updated
    })
  }, [addSession, currentProjectPath])

  const handleCloseTab = useCallback((paneIndex: number, tabId: string) => {
    setPanes((prev) => {
      const pane = prev[paneIndex]
      const tab = pane.tabs.find((t) => t.id === tabId)
      if (tab?.type === 'terminal' && tab.config.terminalId) {
        removeSession(tab.config.terminalId)
      }
      const newTabs = pane.tabs.filter((t) => t.id !== tabId)
      if (newTabs.length === 0) {
        // Remove pane if empty (unless it's the last one)
        if (prev.length <= 1) {
          // Add a new terminal instead of removing last pane
          const newTab = createTerminalTab(currentProjectPath)
          addSession(newTab.config.terminalId!, newTab.name)
          return [{ ...pane, tabs: [newTab], activeTabId: newTab.id }]
        }
        return prev.filter((_, i) => i !== paneIndex)
      }
      const newActiveId = pane.activeTabId === tabId ? newTabs[newTabs.length - 1].id : pane.activeTabId
      const updated = [...prev]
      updated[paneIndex] = { ...pane, tabs: newTabs, activeTabId: newActiveId }
      return updated
    })
  }, [removeSession, addSession, currentProjectPath])

  const handleSplitPane = useCallback((direction: 'horizontal' | 'vertical') => {
    const newTab = createTerminalTab(currentProjectPath)
    addSession(newTab.config.terminalId!, newTab.name)
    setSplitDirection(direction)
    setPanes((prev) => [
      ...prev,
      { id: `pane-${Date.now()}`, tabs: [newTab], activeTabId: newTab.id }
    ])
  }, [addSession, currentProjectPath])

  const renderTab = (tab: TabInfo, isActive: boolean) => {
    if (tab.type === 'terminal') {
      return (
        <TerminalComponent
          id={tab.config.terminalId!}
          isVisible={isActive}
          cwd={tab.config.cwd || currentProjectPath || undefined}
        />
      )
    }
    if (tab.type === 'markdown') {
      return (
        <MarkdownEditor
          id={tab.config.editorId!}
          filePath={tab.config.filePath!}
          isVisible={isActive}
        />
      )
    }
    return null
  }

  const renderPane = (pane: Pane, paneIndex: number) => (
    <div key={pane.id} className="dock-pane">
      <div className="dock-tabbar">
        {pane.tabs.map((tab) => (
          <div
            key={tab.id}
            className={`dock-tab ${tab.id === pane.activeTabId ? 'active' : ''}`}
            onClick={() => {
              setPanes((prev) => {
                const updated = [...prev]
                updated[paneIndex] = { ...updated[paneIndex], activeTabId: tab.id }
                return updated
              })
            }}
          >
            <span className="dock-tab-name">{tab.name}</span>
            <button
              className="dock-tab-close"
              onClick={(e) => {
                e.stopPropagation()
                handleCloseTab(paneIndex, tab.id)
              }}
            >
              ×
            </button>
          </div>
        ))}
        <button
          className="dock-tab-add"
          title="Split right"
          onClick={() => handleSplitPane('horizontal')}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>
        </button>
        <button
          className="dock-tab-add"
          title="Split down"
          onClick={() => handleSplitPane('vertical')}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="12" x2="21" y2="12"/></svg>
        </button>
        <button
          className="dock-tab-add"
          title="New terminal"
          onClick={() => handleAddTerminal(paneIndex)}
        >
          +
        </button>
      </div>
      <div className="dock-tab-content">
        {pane.tabs.map((tab) => (
          <div
            key={tab.id}
            className="dock-tab-panel"
            style={{ display: tab.id === pane.activeTabId ? 'block' : 'none', width: '100%', height: '100%' }}
          >
            {renderTab(tab, tab.id === pane.activeTabId)}
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div className="dock-layout">
      {panes.length === 1 ? (
        renderPane(panes[0], 0)
      ) : (
        <div style={{
          display: 'flex',
          flexDirection: splitDirection === 'vertical' ? 'column' : 'row',
          width: '100%',
          height: '100%'
        }}>
          {panes.map((pane, i) => (
            <div key={pane.id} style={{ flex: 1, overflow: 'hidden', minWidth: 0, minHeight: 0 }}>
              {renderPane(pane, i)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
