import { useCallback, useRef, useState, useEffect } from 'react'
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

type SplitDirection = 'horizontal' | 'vertical'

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

// Draggable splitter component
function Splitter({ direction, onDrag }: { direction: SplitDirection; onDrag: (delta: number) => void }) {
  const [isDragging, setIsDragging] = useState(false)
  const lastPos = useRef(0)

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
    lastPos.current = direction === 'horizontal' ? e.clientX : e.clientY
  }, [direction])

  useEffect(() => {
    if (!isDragging) return

    const cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize'
    document.body.style.cursor = cursor

    const onMouseMove = (ev: MouseEvent) => {
      ev.preventDefault()
      const pos = direction === 'horizontal' ? ev.clientX : ev.clientY
      const delta = pos - lastPos.current
      lastPos.current = pos
      if (delta !== 0) onDrag(delta)
    }

    const onMouseUp = () => {
      setIsDragging(false)
      document.body.style.cursor = ''
    }

    window.addEventListener('mousemove', onMouseMove, { capture: true })
    window.addEventListener('mouseup', onMouseUp, { capture: true })
    return () => {
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', onMouseMove, { capture: true })
      window.removeEventListener('mouseup', onMouseUp, { capture: true })
    }
  }, [isDragging, direction, onDrag])

  return (
    <>
      {isDragging && <div className="dock-splitter-overlay" />}
      <div
        className={`dock-splitter ${direction === 'horizontal' ? 'dock-splitter-h' : 'dock-splitter-v'} ${isDragging ? 'active' : ''}`}
        onMouseDown={onMouseDown}
      />
    </>
  )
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
  const [splitDirection, setSplitDirection] = useState<SplitDirection>('horizontal')
  const [splitRatio, setSplitRatio] = useState(0.5)
  const containerRef = useRef<HTMLDivElement>(null)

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
        if (prev.length <= 1) {
          const newTab = createTerminalTab(currentProjectPath)
          addSession(newTab.config.terminalId!, newTab.name)
          return [{ ...pane, tabs: [newTab], activeTabId: newTab.id }]
        }
        setSplitRatio(0.5)
        return prev.filter((_, i) => i !== paneIndex)
      }
      const newActiveId = pane.activeTabId === tabId ? newTabs[newTabs.length - 1].id : pane.activeTabId
      const updated = [...prev]
      updated[paneIndex] = { ...pane, tabs: newTabs, activeTabId: newActiveId }
      return updated
    })
  }, [removeSession, addSession, currentProjectPath])

  const handleSplitPane = useCallback((direction: SplitDirection) => {
    const newTab = createTerminalTab(currentProjectPath)
    addSession(newTab.config.terminalId!, newTab.name)
    setSplitDirection(direction)
    setSplitRatio(0.5)
    setPanes((prev) => {
      if (prev.length >= 2) {
        // Already split — add tab to second pane instead
        const updated = [...prev]
        updated[1] = {
          ...updated[1],
          tabs: [...updated[1].tabs, newTab],
          activeTabId: newTab.id
        }
        return updated
      }
      return [
        ...prev,
        { id: `pane-${Date.now()}`, tabs: [newTab], activeTabId: newTab.id }
      ]
    })
  }, [addSession, currentProjectPath])

  const handleSplitterDrag = useCallback((delta: number) => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const totalSize = splitDirection === 'horizontal' ? rect.width : rect.height
    if (totalSize === 0) return
    const ratioDelta = delta / totalSize
    setSplitRatio((prev) => Math.max(0.15, Math.min(0.85, prev + ratioDelta)))
  }, [splitDirection])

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

  const dragState = useRef<{ paneIndex: number; tabIndex: number } | null>(null)
  const [dragOverTab, setDragOverTab] = useState<{ paneIndex: number; tabIndex: number; side: 'left' | 'right' } | null>(null)
  const [dropZone, setDropZone] = useState<{ paneIndex: number; zone: 'left' | 'right' | 'top' | 'bottom' | 'center' } | null>(null)

  const handleTabDragStart = useCallback((e: React.DragEvent, paneIndex: number, tabIndex: number) => {
    dragState.current = { paneIndex, tabIndex }
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', '') // required for Firefox
    const target = e.currentTarget as HTMLElement
    target.classList.add('dragging')
  }, [])

  const handleTabDragOver = useCallback((e: React.DragEvent, paneIndex: number, tabIndex: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const midX = rect.left + rect.width / 2
    const side = e.clientX < midX ? 'left' : 'right'
    setDragOverTab({ paneIndex, tabIndex, side })
  }, [])

  const handleTabDragEnd = useCallback(() => {
    dragState.current = null
    setDragOverTab(null)
    setDropZone(null)
    document.querySelectorAll('.dock-tab.dragging').forEach((el) => el.classList.remove('dragging'))
  }, [])

  const handleTabDrop = useCallback((e: React.DragEvent, targetPaneIndex: number, targetTabIndex: number) => {
    e.preventDefault()
    const source = dragState.current
    if (!source) return

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const midX = rect.left + rect.width / 2
    const dropAfter = e.clientX >= midX

    setPanes((prev) => {
      const updated = prev.map((p) => ({ ...p, tabs: [...p.tabs] }))
      const sourcePane = updated[source.paneIndex]
      const [movedTab] = sourcePane.tabs.splice(source.tabIndex, 1)

      const targetPane = updated[targetPaneIndex]
      let insertIndex = dropAfter ? targetTabIndex + 1 : targetTabIndex
      // Adjust if same pane and source was before target
      if (source.paneIndex === targetPaneIndex && source.tabIndex < targetTabIndex) {
        insertIndex -= 1
      }
      targetPane.tabs.splice(insertIndex, 0, movedTab)
      targetPane.activeTabId = movedTab.id

      // Clean up empty source pane
      if (sourcePane.tabs.length === 0 && updated.length > 1) {
        return updated.filter((p) => p.tabs.length > 0)
      }
      return updated
    })

    handleTabDragEnd()
  }, [handleTabDragEnd])

  const renderPane = (pane: Pane, paneIndex: number) => (
    <div key={pane.id} className="dock-pane">
      <div className="dock-tabbar">
        {pane.tabs.map((tab, tabIndex) => (
          <div
            key={tab.id}
            className={`dock-tab ${tab.id === pane.activeTabId ? 'active' : ''} ${
              dragOverTab?.paneIndex === paneIndex && dragOverTab?.tabIndex === tabIndex
                ? `drag-over-${dragOverTab.side}`
                : ''
            }`}
            draggable
            onDragStart={(e) => handleTabDragStart(e, paneIndex, tabIndex)}
            onDragOver={(e) => handleTabDragOver(e, paneIndex, tabIndex)}
            onDragLeave={() => setDragOverTab(null)}
            onDrop={(e) => handleTabDrop(e, paneIndex, tabIndex)}
            onDragEnd={handleTabDragEnd}
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest('.dock-tab-close')) return
              setPanes((prev) => {
                const updated = [...prev]
                updated[paneIndex] = { ...updated[paneIndex], activeTabId: tab.id }
                return updated
              })
              requestAnimationFrame(() => {
                const termArea = document.querySelector('.dock-tab-panel[style*="block"] .terminal-container .xterm-helper-textarea') as HTMLTextAreaElement | null
                termArea?.focus()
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
        <div className="dock-tabbar-actions">
          <button
            className="dock-tab-add"
            title="Split right"
            onClick={() => handleSplitPane('horizontal')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>
          </button>
          <button
            className="dock-tab-add"
            title="Split down"
            onClick={() => handleSplitPane('vertical')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="12" x2="21" y2="12"/></svg>
          </button>
          <button
            className="dock-tab-add"
            title="New terminal"
            onClick={() => handleAddTerminal(paneIndex)}
          >
            +
          </button>
        </div>
      </div>
      <div
        className="dock-tab-content"
        onDragOver={(e) => {
          if (!dragState.current) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
          const x = (e.clientX - rect.left) / rect.width
          const y = (e.clientY - rect.top) / rect.height
          const edgeThreshold = 0.25
          let zone: 'left' | 'right' | 'top' | 'bottom' | 'center' = 'center'
          if (x < edgeThreshold) zone = 'left'
          else if (x > 1 - edgeThreshold) zone = 'right'
          else if (y < edgeThreshold) zone = 'top'
          else if (y > 1 - edgeThreshold) zone = 'bottom'
          setDropZone({ paneIndex, zone })
        }}
        onDragLeave={(e) => {
          if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) {
            setDropZone(null)
          }
        }}
        onDrop={(e) => {
          e.preventDefault()
          const source = dragState.current
          const dz = dropZone
          if (!source || !dz || dz.paneIndex !== paneIndex) {
            handleTabDragEnd()
            return
          }

          if (dz.zone === 'center') {
            // Move tab into this pane
            setPanes((prev) => {
              const updated = prev.map((p) => ({ ...p, tabs: [...p.tabs] }))
              const srcPane = updated[source.paneIndex]
              const [movedTab] = srcPane.tabs.splice(source.tabIndex, 1)
              const tgtPane = updated[paneIndex]
              tgtPane.tabs.push(movedTab)
              tgtPane.activeTabId = movedTab.id
              if (srcPane.tabs.length === 0 && updated.length > 1) {
                if (srcPane.activeTabId === movedTab.id && srcPane.tabs.length > 0) {
                  srcPane.activeTabId = srcPane.tabs[0].id
                }
                return updated.filter((p) => p.tabs.length > 0)
              }
              if (srcPane.tabs.length > 0 && !srcPane.tabs.find(t => t.id === srcPane.activeTabId)) {
                srcPane.activeTabId = srcPane.tabs[0].id
              }
              return updated
            })
          } else {
            // Split: extract tab and create new pane
            const dir: SplitDirection = (dz.zone === 'left' || dz.zone === 'right') ? 'horizontal' : 'vertical'
            setPanes((prev) => {
              const updated = prev.map((p) => ({ ...p, tabs: [...p.tabs] }))
              const srcPane = updated[source.paneIndex]
              const [movedTab] = srcPane.tabs.splice(source.tabIndex, 1)
              const newPane: Pane = { id: `pane-${Date.now()}`, tabs: [movedTab], activeTabId: movedTab.id }

              if (srcPane.tabs.length > 0 && !srcPane.tabs.find(t => t.id === srcPane.activeTabId)) {
                srcPane.activeTabId = srcPane.tabs[0].id
              }

              let result = updated.filter((p) => p.tabs.length > 0)
              const targetIdx = result.findIndex((p) => p.id === pane.id)

              if (dz.zone === 'right' || dz.zone === 'bottom') {
                result.splice(targetIdx + 1, 0, newPane)
              } else {
                result.splice(targetIdx, 0, newPane)
              }

              setSplitDirection(dir)
              setSplitRatio(0.5)
              return result
            })
          }
          handleTabDragEnd()
        }}
      >
        {pane.tabs.map((tab) => (
          <div
            key={tab.id}
            className="dock-tab-panel"
            style={{ display: tab.id === pane.activeTabId ? 'block' : 'none', width: '100%', height: '100%' }}
          >
            {renderTab(tab, tab.id === pane.activeTabId)}
          </div>
        ))}
        {dropZone?.paneIndex === paneIndex && dragState.current && (
          <div className="dock-drop-overlay">
            <div className={`dock-drop-zone dock-drop-${dropZone.zone}`} />
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="dock-layout" ref={containerRef}>
      {panes.length === 1 ? (
        renderPane(panes[0], 0)
      ) : (
        <div className={`dock-split ${splitDirection === 'vertical' ? 'dock-split-v' : 'dock-split-h'}`}>
          <div className="dock-split-pane" style={{
            [splitDirection === 'horizontal' ? 'width' : 'height']: `calc(${splitRatio * 100}% - 2px)`
          }}>
            {renderPane(panes[0], 0)}
          </div>
          <Splitter direction={splitDirection} onDrag={handleSplitterDrag} />
          <div className="dock-split-pane" style={{
            [splitDirection === 'horizontal' ? 'width' : 'height']: `calc(${(1 - splitRatio) * 100}% - 2px)`
          }}>
            {renderPane(panes[1], 1)}
          </div>
        </div>
      )}
    </div>
  )
}
