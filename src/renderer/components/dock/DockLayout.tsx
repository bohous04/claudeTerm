import { useCallback, useRef, useState, useEffect } from 'react'
import { TerminalComponent } from '../terminal/TerminalComponent'
import { MarkdownEditor } from '../editor/MarkdownEditor'
import { DiffViewer } from '../editor/DiffViewer'
import { WelcomeScreen } from '../welcome/WelcomeScreen'
import { DockerPrompt } from '../container/DockerPrompt'
import { useTerminalStore, TerminalStatus } from '../../stores/terminal-store'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import './DockLayout.css'

// ─── Types ───────────────────────────────────────────────────────────

let idCounter = 0
function uid(): string { return `n-${++idCounter}` }

interface TabInfo {
  id: string
  name: string
  type: 'terminal' | 'markdown' | 'diff'
  config: Record<string, string | undefined>
}

interface PaneNode {
  kind: 'pane'
  id: string
  tabs: TabInfo[]
  activeTabId: string
}

interface SplitNode {
  kind: 'split'
  id: string
  direction: 'horizontal' | 'vertical'
  ratio: number
  children: [DockNode, DockNode]
}

type DockNode = PaneNode | SplitNode
type DropZone = 'left' | 'right' | 'top' | 'bottom' | 'center'

// ─── Helpers ─────────────────────────────────────────────────────────

function getShellName(): string {
  const p = window.api.window.platform
  if (p === 'win32') return 'PowerShell'
  if (p === 'darwin') return 'zsh'
  return 'bash'
}

let tabCounter = 0
function createTerminalTab(cwd?: string | null, containerId?: string | null): TabInfo {
  tabCounter++
  const s = getShellName()
  return {
    id: `tab-${tabCounter}`,
    name: tabCounter === 1 ? 'Terminal' : `${s} ${tabCounter}`,
    type: 'terminal',
    config: { terminalId: `term-${tabCounter}`, cwd: cwd || undefined, containerId: containerId || undefined }
  }
}

function createPane(tabs: TabInfo[]): PaneNode {
  return { kind: 'pane', id: uid(), tabs, activeTabId: tabs[0].id }
}

// Deep-clone a node tree (immutable updates)
function cloneNode(node: DockNode): DockNode {
  if (node.kind === 'pane') return { ...node, tabs: [...node.tabs] }
  return { ...node, children: [cloneNode(node.children[0]), cloneNode(node.children[1])] }
}

// Find a pane by id in the tree
function findPane(node: DockNode, paneId: string): PaneNode | null {
  if (node.kind === 'pane') return node.id === paneId ? node : null
  return findPane(node.children[0], paneId) || findPane(node.children[1], paneId)
}

// Replace a node by id in the tree, returns new root
function replaceNode(root: DockNode, targetId: string, replacement: DockNode): DockNode {
  if (root.id === targetId) return replacement
  if (root.kind === 'pane') return root
  return {
    ...root,
    children: [
      replaceNode(root.children[0], targetId, replacement),
      replaceNode(root.children[1], targetId, replacement)
    ] as [DockNode, DockNode]
  }
}

// Remove a pane from the tree; if a split has an empty side, collapse to the other side
function removePane(root: DockNode, paneId: string): DockNode | null {
  if (root.kind === 'pane') return root.id === paneId ? null : root
  const left = removePane(root.children[0], paneId)
  const right = removePane(root.children[1], paneId)
  if (!left) return right
  if (!right) return left
  return { ...root, children: [left, right] as [DockNode, DockNode] }
}

// Collect all panes (flat)
function allPanes(node: DockNode): PaneNode[] {
  if (node.kind === 'pane') return [node]
  return [...allPanes(node.children[0]), ...allPanes(node.children[1])]
}

// ─── Splitter ────────────────────────────────────────────────────────

function Splitter({ direction, onDrag }: { direction: 'horizontal' | 'vertical'; onDrag: (delta: number) => void }) {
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
    document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize'
    const onMove = (ev: MouseEvent) => {
      ev.preventDefault()
      const pos = direction === 'horizontal' ? ev.clientX : ev.clientY
      const d = pos - lastPos.current
      lastPos.current = pos
      if (d !== 0) onDrag(d)
    }
    const onUp = () => { setIsDragging(false); document.body.style.cursor = '' }
    window.addEventListener('mousemove', onMove, { capture: true })
    window.addEventListener('mouseup', onUp, { capture: true })
    return () => {
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', onMove, { capture: true })
      window.removeEventListener('mouseup', onUp, { capture: true })
    }
  }, [isDragging, direction, onDrag])

  return (
    <>
      {isDragging && <div className="dock-splitter-overlay" />}
      <div
        className={`dock-splitter dock-splitter-${direction === 'horizontal' ? 'h' : 'v'} ${isDragging ? 'active' : ''}`}
        onMouseDown={onMouseDown}
      />
    </>
  )
}

// ─── Main Component ──────────────────────────────────────────────────

function TerminalStatusIndicator({ terminalId }: { terminalId: string }) {
  const status = useTerminalStore(
    useCallback((s) => s.statuses[terminalId] || 'idle', [terminalId])
  )
  if (status === 'idle') return <span className="term-status term-status-idle" />
  if (status === 'working') return <span className="term-status term-status-working" />
  return <span className="term-status term-status-done">✓</span>
}

export function DockLayout() {
  const addSession = useTerminalStore((s) => s.addSession)
  const removeSession = useTerminalStore((s) => s.removeSession)
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const containerId = useProjectStore((s) => s.containerId)
  const setOpenMarkdownFile = useDockStore((s) => s.setOpenMarkdownFile)
  const setOpenDiffView = useDockStore((s) => s.setOpenDiffView)
  const setOpenNewTerminal = useDockStore((s) => s.setOpenNewTerminal)
  const setCloseContainerTabs = useDockStore((s) => s.setCloseContainerTabs)

  // ─── State: tree of panes ────────────────────────────────────────
  const initialTab = useRef(createTerminalTab())
  const [root, setRoot] = useState<DockNode>(() => createPane([initialTab.current]))

  // ─── Init session on mount ───────────────────────────────────────
  useEffect(() => {
    addSession(initialTab.current.config.terminalId!, initialTab.current.name)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Recreate initial terminal when containerId becomes available ──
  const prevContainerId = useRef<string | null>(null)
  useEffect(() => {
    if (containerId && containerId !== prevContainerId.current) {
      prevContainerId.current = containerId
      // Replace all terminal tabs that have no containerId with ones that do
      setRoot((prev) => {
        const tree = cloneNode(prev)
        for (const pane of allPanes(tree)) {
          for (let i = 0; i < pane.tabs.length; i++) {
            const tab = pane.tabs[i]
            if (tab.type === 'terminal' && !tab.config.containerId) {
              // Destroy old session and create new one with containerId
              const oldTermId = tab.config.terminalId!
              removeSession(oldTermId)
              const newTab = createTerminalTab(currentProjectPath, containerId)
              addSession(newTab.config.terminalId!, newTab.name)
              pane.tabs[i] = newTab
              if (pane.activeTabId === tab.id) pane.activeTabId = newTab.id
            }
          }
        }
        return tree
      })
    }
  }, [containerId, currentProjectPath, addSession, removeSession])

  // ─── Markdown open integration ───────────────────────────────────
  const openMdRef = useRef((filePath: string) => {
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const panes = allPanes(tree)
      for (const pane of panes) {
        const existing = pane.tabs.find((t) => t.type === 'markdown' && t.config.filePath === filePath)
        if (existing) {
          pane.activeTabId = existing.id
          return tree
        }
      }
      tabCounter++
      const name = filePath.split('/').pop() || 'untitled.md'
      const tab: TabInfo = { id: `tab-${tabCounter}`, name, type: 'markdown', config: { filePath, editorId: `editor-${tabCounter}` } }
      panes[0].tabs.push(tab)
      panes[0].activeTabId = tab.id
      return tree
    })
  })

  const openDiffRef = useRef((filePath: string, projectPath: string, staged: boolean) => {
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const panes = allPanes(tree)
      // Check if already open
      for (const pane of panes) {
        const existing = pane.tabs.find((t) => t.type === 'diff' && t.config.filePath === filePath)
        if (existing) {
          pane.activeTabId = existing.id
          return tree
        }
      }
      tabCounter++
      const name = `${filePath.split('/').pop()} (diff)`
      const tab: TabInfo = { id: `tab-${tabCounter}`, name, type: 'diff', config: { filePath, projectPath, staged: staged ? 'true' : 'false', diffId: `diff-${tabCounter}` } }
      panes[0].tabs.push(tab)
      panes[0].activeTabId = tab.id
      return tree
    })
  })

  const openNewTerminalRef = useRef(() => {
    const cProjectPath = useProjectStore.getState().currentProjectPath
    const cContainerId = useProjectStore.getState().containerId
    const tab = createTerminalTab(cProjectPath, cContainerId)
    addSession(tab.config.terminalId!, tab.name)
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const panes = allPanes(tree)
      if (panes.length > 0) {
        panes[0].tabs.push(tab)
        panes[0].activeTabId = tab.id
        return tree
      }
      return createPane([tab])
    })
  })

  const removeSessionRef = useRef(removeSession)
  removeSessionRef.current = removeSession

  useEffect(() => {
    setOpenMarkdownFile((f: string) => openMdRef.current(f))
    setOpenDiffView((f: string, p: string, s: boolean) => openDiffRef.current(f, p, s))
    setOpenNewTerminal(() => openNewTerminalRef.current())
    setCloseContainerTabs(() => {
      setRoot((prev) => {
        let tree = cloneNode(prev)
        for (const pane of allPanes(tree)) {
          for (const tab of pane.tabs) {
            if (tab.type === 'terminal' && tab.config.containerId && tab.config.terminalId) {
              removeSessionRef.current(tab.config.terminalId)
            }
          }
          pane.tabs = pane.tabs.filter(t => !(t.type === 'terminal' && t.config.containerId))
          if (pane.tabs.length > 0 && !pane.tabs.find(t => t.id === pane.activeTabId)) {
            pane.activeTabId = pane.tabs[pane.tabs.length - 1].id
          }
        }
        // Clean up empty panes
        for (const pane of allPanes(tree)) {
          if (pane.tabs.length === 0) {
            const collapsed = removePane(tree, pane.id)
            if (collapsed) tree = collapsed
          }
        }
        return tree
      })
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ─── Drag state ──────────────────────────────────────────────────
  const dragSource = useRef<{ paneId: string; tabIndex: number } | null>(null)
  const [dragOverTab, setDragOverTab] = useState<{ paneId: string; tabIndex: number; side: 'left' | 'right' } | null>(null)
  const [dropZone, setDropZone] = useState<{ paneId: string; zone: DropZone } | null>(null)

  const clearDrag = useCallback(() => {
    dragSource.current = null
    setDragOverTab(null)
    setDropZone(null)
    document.querySelectorAll('.dock-tab.dragging').forEach((el) => el.classList.remove('dragging'))
  }, [])

  // ─── Actions ─────────────────────────────────────────────────────

  const addTerminal = useCallback((paneId: string) => {
    const tab = createTerminalTab(currentProjectPath, containerId)
    addSession(tab.config.terminalId!, tab.name)
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const pane = findPane(tree, paneId)
      if (pane) { pane.tabs.push(tab); pane.activeTabId = tab.id }
      return tree
    })
  }, [addSession, currentProjectPath, containerId])

  const closeTab = useCallback((paneId: string, tabId: string) => {
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const pane = findPane(tree, paneId)
      if (!pane) return tree
      const tab = pane.tabs.find((t) => t.id === tabId)
      if (tab?.type === 'terminal' && tab.config.terminalId) removeSession(tab.config.terminalId)
      pane.tabs = pane.tabs.filter((t) => t.id !== tabId)
      if (pane.tabs.length === 0) {
        const collapsed = removePane(tree, paneId)
        if (collapsed) return collapsed
        // Last pane — keep it empty, welcome screen will show
        pane.activeTabId = ''
        return tree
      }
      if (!pane.tabs.find((t) => t.id === pane.activeTabId)) pane.activeTabId = pane.tabs[pane.tabs.length - 1].id
      return tree
    })
  }, [removeSession, addSession, currentProjectPath])

  const splitPane = useCallback((paneId: string, direction: 'horizontal' | 'vertical') => {
    const tab = createTerminalTab(currentProjectPath, containerId)
    addSession(tab.config.terminalId!, tab.name)
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const pane = findPane(tree, paneId)
      if (!pane) return tree
      const newPane = createPane([tab])
      const split: SplitNode = { kind: 'split', id: uid(), direction, ratio: 0.5, children: [{ ...pane }, newPane] }
      return replaceNode(tree, paneId, split)
    })
  }, [addSession, currentProjectPath, containerId])

  // ─── Drop handling ───────────────────────────────────────────────

  const handleContentDrop = useCallback((targetPaneId: string) => {
    const src = dragSource.current
    const dz = dropZone
    if (!src || !dz || dz.paneId !== targetPaneId) { clearDrag(); return }

    setRoot((prev) => {
      const tree = cloneNode(prev)
      const srcPane = findPane(tree, src.paneId)
      if (!srcPane) return tree
      const [movedTab] = srcPane.tabs.splice(src.tabIndex, 1)
      if (srcPane.tabs.length > 0 && !srcPane.tabs.find(t => t.id === srcPane.activeTabId)) {
        srcPane.activeTabId = srcPane.tabs[0].id
      }

      if (dz.zone === 'center') {
        const tgtPane = findPane(tree, targetPaneId)
        if (tgtPane) { tgtPane.tabs.push(movedTab); tgtPane.activeTabId = movedTab.id }
      } else {
        const dir: 'horizontal' | 'vertical' = (dz.zone === 'left' || dz.zone === 'right') ? 'horizontal' : 'vertical'
        const tgtPane = findPane(tree, targetPaneId)
        if (tgtPane) {
          const newPane = createPane([movedTab])
          const first = dz.zone === 'left' || dz.zone === 'top'
          const split: SplitNode = {
            kind: 'split', id: uid(), direction: dir, ratio: 0.5,
            children: first ? [newPane, { ...tgtPane }] : [{ ...tgtPane }, newPane]
          }
          const result = replaceNode(tree, targetPaneId, split)
          // Clean up empty source pane
          if (srcPane.tabs.length === 0) {
            return removePane(result, srcPane.id) || result
          }
          return result
        }
      }

      // Clean up empty source pane
      if (srcPane.tabs.length === 0) {
        return removePane(tree, srcPane.id) || tree
      }
      return tree
    })
    clearDrag()
  }, [dropZone, clearDrag])

  const handleTabBarDrop = useCallback((targetPaneId: string, targetTabIndex: number, dropAfter: boolean) => {
    const src = dragSource.current
    if (!src) return
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const srcPane = findPane(tree, src.paneId)
      if (!srcPane) return tree
      const [movedTab] = srcPane.tabs.splice(src.tabIndex, 1)
      const tgtPane = findPane(tree, targetPaneId)
      if (!tgtPane) return tree
      let idx = dropAfter ? targetTabIndex + 1 : targetTabIndex
      if (src.paneId === targetPaneId && src.tabIndex < targetTabIndex) idx--
      tgtPane.tabs.splice(idx, 0, movedTab)
      tgtPane.activeTabId = movedTab.id
      if (srcPane.tabs.length > 0 && !srcPane.tabs.find(t => t.id === srcPane.activeTabId)) {
        srcPane.activeTabId = srcPane.tabs[0].id
      }
      if (srcPane.tabs.length === 0) return removePane(tree, srcPane.id) || tree
      return tree
    })
    clearDrag()
  }, [clearDrag])

  // ─── Render a tab's content ──────────────────────────────────────

  const renderTabContent = (tab: TabInfo, isActive: boolean) => {
    if (tab.type === 'terminal') {
      return <TerminalComponent id={tab.config.terminalId!} isVisible={isActive} cwd={tab.config.cwd || currentProjectPath || undefined} containerId={tab.config.containerId} containerMode={!!tab.config.containerId} />
    }
    if (tab.type === 'markdown') {
      return <MarkdownEditor id={tab.config.editorId!} filePath={tab.config.filePath!} isVisible={isActive} />
    }
    if (tab.type === 'diff') {
      return <DiffViewer id={tab.config.diffId!} filePath={tab.config.filePath!} projectPath={tab.config.projectPath!} staged={tab.config.staged === 'true'} isVisible={isActive} />
    }
    return null
  }

  // ─── Render a pane (tabs + content) ──────────────────────────────

  const renderPane = (pane: PaneNode) => (
    <div className="dock-pane" key={pane.id}>
      <div className="dock-tabbar">
        {pane.tabs.map((tab, ti) => (
          <div
            key={tab.id}
            className={`dock-tab ${tab.id === pane.activeTabId ? 'active' : ''} ${
              dragOverTab?.paneId === pane.id && dragOverTab.tabIndex === ti ? `drag-over-${dragOverTab.side}` : ''
            }`}
            draggable
            onDragStart={(e) => {
              dragSource.current = { paneId: pane.id, tabIndex: ti }
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', '')
              ;(e.currentTarget as HTMLElement).classList.add('dragging')
            }}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
              setDragOverTab({ paneId: pane.id, tabIndex: ti, side: e.clientX < rect.left + rect.width / 2 ? 'left' : 'right' })
            }}
            onDragLeave={() => setDragOverTab(null)}
            onDrop={(e) => {
              e.preventDefault()
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
              handleTabBarDrop(pane.id, ti, e.clientX >= rect.left + rect.width / 2)
            }}
            onDragEnd={clearDrag}
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest('.dock-tab-close')) return
              setRoot((prev) => {
                const tree = cloneNode(prev)
                const p = findPane(tree, pane.id)
                if (p) p.activeTabId = tab.id
                return tree
              })
              requestAnimationFrame(() => {
                const ta = document.querySelector('.dock-tab-panel[style*="block"] .xterm-helper-textarea') as HTMLTextAreaElement | null
                ta?.focus()
              })
            }}
          >
            {tab.type === 'terminal' && tab.config.terminalId && (
              <TerminalStatusIndicator terminalId={tab.config.terminalId} />
            )}
            <span className="dock-tab-name">{tab.name}</span>
            <button className="dock-tab-close" onClick={(e) => { e.stopPropagation(); closeTab(pane.id, tab.id) }}>×</button>
          </div>
        ))}
        <div className="dock-tabbar-actions">
          <button className="dock-tab-add" title="Split right" onClick={() => splitPane(pane.id, 'horizontal')}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>
          </button>
          <button className="dock-tab-add" title="Split down" onClick={() => splitPane(pane.id, 'vertical')}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="12" x2="21" y2="12"/></svg>
          </button>
          <button className="dock-tab-add" title="New terminal" onClick={() => addTerminal(pane.id)}>+</button>
        </div>
      </div>
      <div
        className="dock-tab-content"
        onDragOver={(e) => {
          if (!dragSource.current) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
          const x = (e.clientX - rect.left) / rect.width
          const y = (e.clientY - rect.top) / rect.height
          const t = 0.25
          let zone: DropZone = 'center'
          if (x < t) zone = 'left'
          else if (x > 1 - t) zone = 'right'
          else if (y < t) zone = 'top'
          else if (y > 1 - t) zone = 'bottom'
          setDropZone({ paneId: pane.id, zone })
        }}
        onDragLeave={(e) => {
          if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDropZone(null)
        }}
        onDrop={(e) => { e.preventDefault(); handleContentDrop(pane.id) }}
      >
        {pane.tabs.map((tab) => (
          <div key={tab.id} className="dock-tab-panel" style={{ display: tab.id === pane.activeTabId ? 'block' : 'none', width: '100%', height: '100%' }}>
            {renderTabContent(tab, tab.id === pane.activeTabId)}
          </div>
        ))}
        {dropZone?.paneId === pane.id && dragSource.current && (
          <div className="dock-drop-overlay">
            <div className={`dock-drop-zone dock-drop-${dropZone.zone}`} />
          </div>
        )}
      </div>
    </div>
  )

  // ─── Render tree recursively ─────────────────────────────────────

  const renderNode = (node: DockNode): React.ReactNode => {
    if (node.kind === 'pane') return renderPane(node)

    const { direction, ratio, children } = node
    const prop = direction === 'horizontal' ? 'width' : 'height'

    return (
      <div className={`dock-split dock-split-${direction === 'horizontal' ? 'h' : 'v'}`} key={node.id}>
        <div className="dock-split-pane" style={{ [prop]: `calc(${ratio * 100}% - 2px)` }}>
          {renderNode(children[0])}
        </div>
        <Splitter
          direction={direction}
          onDrag={(delta) => {
            setRoot((prev) => {
              const tree = cloneNode(prev)
              // Find this split node and update ratio
              const update = (n: DockNode): DockNode => {
                if (n.id === node.id && n.kind === 'split') {
                  const el = document.querySelector(`[data-split-id="${node.id}"]`)
                  const size = el ? (direction === 'horizontal' ? el.clientWidth : el.clientHeight) : 1000
                  const newRatio = Math.max(0.15, Math.min(0.85, n.ratio + delta / size))
                  return { ...n, ratio: newRatio }
                }
                if (n.kind === 'split') {
                  return { ...n, children: [update(n.children[0]), update(n.children[1])] as [DockNode, DockNode] }
                }
                return n
              }
              return update(tree)
            })
          }}
        />
        <div className="dock-split-pane" style={{ [prop]: `calc(${(1 - ratio) * 100}% - 2px)` }}>
          {renderNode(children[1])}
        </div>
      </div>
    )
  }

  // Add data-split-id for size measurement
  const renderNodeWithId = (node: DockNode): React.ReactNode => {
    if (node.kind === 'pane') return renderPane(node)
    const { direction, ratio, children } = node
    const prop = direction === 'horizontal' ? 'width' : 'height'
    return (
      <div className={`dock-split dock-split-${direction === 'horizontal' ? 'h' : 'v'}`} key={node.id} data-split-id={node.id}>
        <div className="dock-split-pane" style={{ [prop]: `calc(${ratio * 100}% - 2px)` }}>
          {renderNodeWithId(children[0])}
        </div>
        <Splitter
          direction={direction}
          onDrag={(delta) => {
            setRoot((prev) => {
              const update = (n: DockNode): DockNode => {
                if (n.id === node.id && n.kind === 'split') {
                  const el = document.querySelector(`[data-split-id="${node.id}"]`) as HTMLElement | null
                  const size = el ? (direction === 'horizontal' ? el.clientWidth : el.clientHeight) : 1000
                  return { ...n, ratio: Math.max(0.15, Math.min(0.85, n.ratio + delta / size)) }
                }
                if (n.kind === 'split') return { ...n, children: [update(n.children[0]), update(n.children[1])] as [DockNode, DockNode] }
                return n
              }
              return update(cloneNode(prev))
            })
          }}
        />
        <div className="dock-split-pane" style={{ [prop]: `calc(${(1 - ratio) * 100}% - 2px)` }}>
          {renderNodeWithId(children[1])}
        </div>
      </div>
    )
  }

  const totalTabs = allPanes(root).reduce((sum, p) => sum + p.tabs.length, 0)
  const [emptyContainerState, setEmptyContainerState] = useState<'checking' | 'stopped' | 'running' | null>(null)
  const [emptyHasConfig, setEmptyHasConfig] = useState(false)

  useEffect(() => {
    if (totalTabs > 0 || !currentProjectPath) {
      setEmptyContainerState(null)
      return
    }
    setEmptyContainerState('checking')
    Promise.all([
      window.api.container.hasConfig(currentProjectPath),
      window.api.container.status(currentProjectPath)
    ]).then(([has, status]) => {
      setEmptyHasConfig(has)
      setEmptyContainerState(status.state === 'running' ? 'running' : 'stopped')
    }).catch(() => {
      setEmptyContainerState('stopped')
    })
  }, [totalTabs, currentProjectPath])

  const setContainerId = useProjectStore((s) => s.setContainerId)

  const handleEmptyStart = async () => {
    if (!currentProjectPath) return
    const cId = await window.api.container.start(currentProjectPath)
    setContainerId(cId)
    const tab = createTerminalTab(currentProjectPath, cId)
    addSession(tab.config.terminalId!, tab.name)
    setRoot(createPane([tab]))
  }

  const handleEmptyAutoGenerate = async () => {
    if (!currentProjectPath) return
    await window.api.container.autoGenerate(currentProjectPath)
    setEmptyHasConfig(true)
  }

  const handleEmptySkip = () => {
    const tab = createTerminalTab(currentProjectPath, null)
    addSession(tab.config.terminalId!, tab.name)
    setRoot(createPane([tab]))
  }

  if (totalTabs === 0) {
    return <div className="dock-layout"><WelcomeScreen /></div>
  }

  return (
    <div className="dock-layout">
      {renderNodeWithId(root)}
    </div>
  )
}
