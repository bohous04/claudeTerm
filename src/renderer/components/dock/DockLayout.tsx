import { useCallback, useRef, useState, useEffect } from 'react'
import { TerminalComponent } from '../terminal/TerminalComponent'
import { MarkdownEditor } from '../editor/MarkdownEditor'
import { DiffViewer } from '../editor/DiffViewer'
import { WelcomeScreen } from '../welcome/WelcomeScreen'
import { DockerPrompt } from '../container/DockerPrompt'
import { useTerminalStore, TerminalStatus } from '../../stores/terminal-store'
import { useProjectStore, hostToContainerPath } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import { ContextMenu } from '../explorer/ContextMenu'
import { useWorktreeStore } from '../../stores/worktree-store'
import { SessionPickerModal } from '../modals/SessionPickerModal'
import { SessionResolveModal } from '../modals/SessionResolveModal'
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
const projectTabCounts: Record<string, number> = {}

function createTerminalTab(cwd?: string | null, containerId?: string | null, containerCwd?: string): TabInfo {
  tabCounter++
  const projectName = cwd ? cwd.split('/').pop() || '' : ''
  let label: string
  if (projectName) {
    projectTabCounts[projectName] = (projectTabCounts[projectName] || 0) + 1
    label = `${projectName} ${projectTabCounts[projectName]}`
  } else {
    label = tabCounter === 1 ? 'Terminal' : `${getShellName()} ${tabCounter}`
  }
  return {
    id: `tab-${tabCounter}`,
    name: label,
    type: 'terminal',
    config: { terminalId: `term-${tabCounter}`, cwd: cwd || undefined, containerId: containerId || undefined, containerCwd, tabNum: String(projectTabCounts[projectName] || '') }
  }
}

function createPane(tabs: TabInfo[]): PaneNode {
  return { kind: 'pane', id: uid(), tabs, activeTabId: tabs[0].id }
}

/** Clone tree and activate the first tab matching `predicate`. Returns null if no match. */
function focusTabByPredicate(root: DockNode, predicate: (t: TabInfo) => boolean): DockNode | null {
  // Search original tree first (read-only) to avoid wasted clones
  let found = false
  for (const pane of allPanes(root)) {
    if (pane.tabs.some(predicate)) { found = true; break }
  }
  if (!found) return null
  const tree = cloneNode(root)
  for (const pane of allPanes(tree)) {
    const match = pane.tabs.find(predicate)
    if (match) { pane.activeTabId = match.id; return tree }
  }
  return null
}

/** Clone tree and add tab to the first pane (or create a new pane). */
function addTabToFirstPane(root: DockNode, tab: TabInfo): DockNode {
  const tree = cloneNode(root)
  const panes = allPanes(tree)
  if (panes.length > 0) {
    panes[0].tabs.push(tab)
    panes[0].activeTabId = tab.id
    return tree
  }
  return createPane([tab])
}

function tabGroupKey(tab: TabInfo): string {
  return tab.config.cwd?.split('/').pop() || '__ungrouped__'
}

function extractGroupTabs(pane: PaneNode, groupKey: string): TabInfo[] {
  const moved = pane.tabs.filter(t => tabGroupKey(t) === groupKey)
  pane.tabs = pane.tabs.filter(t => !moved.includes(t))
  return moved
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
  const hasCC = useWorktreeStore(
    useCallback((s) => s.ccSessions.some((c) => c.terminalId === terminalId), [terminalId])
  )
  const status = useTerminalStore(
    useCallback((s) => s.statuses[terminalId] || 'idle', [terminalId])
  )
  // No CC session → gray dot. Ignore shell-only activity (banners, `ls`, etc).
  if (!hasCC) return <span className="term-status term-status-idle" />
  // CC ready and waiting for input → green check.
  if (status === 'done') return <span className="term-status term-status-done">✓</span>
  // CC running (starting up or processing) → spinner.
  return <span className="term-status term-status-working" />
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
  const setFocusContainerTab = useDockStore((s) => s.setFocusContainerTab)
  const setFocusSessionTab = useDockStore((s) => s.setFocusSessionTab)

  const worktreeSessions = useWorktreeStore((s) => s.sessions)

  const [showSessionPicker, setShowSessionPicker] = useState<{ terminalId: string; pid: string } | null>(null)
  const [showResolveModal, setShowResolveModal] = useState<{ sessionId: string; name: string; branch: string; aheadCount: number } | null>(null)

  // ─── State: tree of panes ────────────────────────────────────────
  const initialTab = useRef(createTerminalTab())
  const [root, setRoot] = useState<DockNode>(() => createPane([initialTab.current]))

  // ─── Init session on mount (deferred to avoid setState-during-render warning) ──
  useEffect(() => {
    queueMicrotask(() => addSession(initialTab.current.config.terminalId!, initialTab.current.name))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Add a new tab when containerId changes (new container started or project switched) ──
  const prevContainerId = useRef<string | null>(null)
  useEffect(() => {
    if (!containerId || containerId === prevContainerId.current) return
    prevContainerId.current = containerId

    // Single setRoot: focus existing container tab or create new one
    const newTab = createTerminalTab(currentProjectPath, containerId)
    let tabCreated = false
    setRoot((prev) => {
      // If a tab for this container already exists, just focus it
      const focused = focusTabByPredicate(prev, (t) => t.type === 'terminal' && t.config.containerId === containerId)
      if (focused) return focused

      // Otherwise, remove local terminals and add the container tab
      tabCreated = true
      const tree = cloneNode(prev)
      const panes = allPanes(tree)
      if (panes.length > 0) {
        const localTerminals = panes[0].tabs.filter((t) => t.type === 'terminal' && !t.config.containerId)
        for (const lt of localTerminals) {
          if (lt.config.terminalId) removeSession(lt.config.terminalId)
        }
        panes[0].tabs = panes[0].tabs.filter((t) => !(t.type === 'terminal' && !t.config.containerId))
        panes[0].tabs.push(newTab)
        panes[0].activeTabId = newTab.id
      } else {
        return createPane([newTab])
      }
      return tree
    })
    if (tabCreated) addSession(newTab.config.terminalId!, newTab.name)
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

  const openNewTerminalRef = useRef((targetPath?: string) => {
    const cProjectPath = useProjectStore.getState().currentProjectPath
    const cContainerId = useProjectStore.getState().containerId
    let cwd: string | null = cProjectPath
    let containerCwd: string | undefined
    if (targetPath) {
      if (cContainerId && cProjectPath) {
        containerCwd = hostToContainerPath(cProjectPath, targetPath)
      } else {
        cwd = targetPath
      }
    }
    const tab = createTerminalTab(cwd, cContainerId, containerCwd)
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
  const addSessionRef = useRef(addSession)
  addSessionRef.current = addSession
  const currentProjectPathRef = useRef(currentProjectPath)
  currentProjectPathRef.current = currentProjectPath

  useEffect(() => {
    setOpenMarkdownFile((f: string) => openMdRef.current(f))
    setOpenDiffView((f: string, p: string, s: boolean) => openDiffRef.current(f, p, s))
    setOpenNewTerminal((p?: string) => openNewTerminalRef.current(p))
    setFocusContainerTab((cId: string) => {
      setRoot((prev) => {
        // Single pass: exact containerId match, tracking any terminal as fallback
        let exactPaneIdx = -1, exactTabId = ''
        let fallbackPaneIdx = -1, fallbackTabId = ''
        const panes = allPanes(prev)
        for (let i = 0; i < panes.length; i++) {
          for (const t of panes[i].tabs) {
            if (t.type !== 'terminal') continue
            if (t.config.containerId === cId) { exactPaneIdx = i; exactTabId = t.id; break }
            if (fallbackPaneIdx === -1) { fallbackPaneIdx = i; fallbackTabId = t.id }
          }
          if (exactPaneIdx >= 0) break
        }
        const idx = exactPaneIdx >= 0 ? exactPaneIdx : fallbackPaneIdx
        const tabId = exactPaneIdx >= 0 ? exactTabId : fallbackTabId
        if (idx < 0) return prev
        const tree = cloneNode(prev)
        allPanes(tree)[idx].activeTabId = tabId
        return tree
      })
    })
    setFocusSessionTab((sessionId: string | null, cId: string) => {
      // sessionId=null means "main checkout" (container terminal without worktreeSessionId)
      const matchTab = (t: TabInfo) => {
        if (t.type !== 'terminal' || t.config.containerId !== cId) return false
        return sessionId === null ? !t.config.worktreeSessionId : t.config.worktreeSessionId === sessionId
      }

      // Build the new tab outside setRoot (if needed), then do a single state update
      let newTab: TabInfo | null = null
      if (sessionId === null) {
        newTab = createTerminalTab(currentProjectPathRef.current, cId)
      } else {
        const session = useWorktreeStore.getState().sessions.find(s => s.id === sessionId)
        if (!session) return
        const pPath = currentProjectPathRef.current
        newTab = createTerminalTab(pPath, cId)
        newTab.name = session.name
        newTab.config.worktreeSessionId = session.id
        newTab.config.worktreePath = session.worktreePath
      }

      let created = false
      setRoot((prev) => {
        const focused = focusTabByPredicate(prev, matchTab)
        if (focused) return focused
        created = true
        return addTabToFirstPane(prev, newTab!)
      })

      if (created) {
        addSessionRef.current(newTab.config.terminalId!, newTab.name)
        if (sessionId !== null) {
          window.api.worktree.setActive(sessionId, newTab.config.terminalId!).catch(() => {})
          useWorktreeStore.getState().refresh(cId, currentProjectPathRef.current || '').catch(() => {})
        }
      }
    })
    setCloseContainerTabs((targetContainerId?: string) => {
      setRoot((prev) => {
        let tree = cloneNode(prev)
        const shouldClose = (tab: TabInfo) =>
          tab.type === 'terminal' && tab.config.containerId &&
          (!targetContainerId || tab.config.containerId === targetContainerId)
        for (const pane of allPanes(tree)) {
          for (const tab of pane.tabs) {
            if (shouldClose(tab) && tab.config.terminalId) {
              removeSessionRef.current(tab.config.terminalId)
            }
          }
          pane.tabs = pane.tabs.filter(t => !shouldClose(t))
          if (pane.tabs.length > 0 && !pane.tabs.find(t => t.id === pane.activeTabId)) {
            pane.activeTabId = pane.tabs[pane.tabs.length - 1].id
          }
        }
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

  // ─── Worktree OSC event listeners ────────────────────────────────
  useEffect(() => {
    const unsubRequest = window.api.worktree.onSessionRequest((terminalId, pid) => {
      setShowSessionPicker({ terminalId, pid })
    })
    const unsubStart = window.api.worktree.onCCStart((terminalId) => {
      const session = useWorktreeStore.getState().sessions.find(s => s.terminalId === terminalId)
      useWorktreeStore.getState().addCCSession(terminalId, !!session, session?.id || null)
      // CC just started — force the indicator into the loading state regardless
      // of any pre-CC shell activity that may have left it at 'done'.
      useTerminalStore.getState().setStatus(terminalId, 'working')
    })
    const unsubStop = window.api.worktree.onCCStop((terminalId) => {
      useWorktreeStore.getState().removeCCSession(terminalId)
      // CC exited — reset the status so a fresh cc-start starts clean.
      useTerminalStore.getState().setStatus(terminalId, 'idle')
      const session = useWorktreeStore.getState().sessions.find(s => s.terminalId === terminalId)
      if (session) {
        window.api.worktree.setDormant(session.id)
        const cId = useProjectStore.getState().containerId
        const pPath = useProjectStore.getState().currentProjectPath
        if (cId && pPath) {
          window.api.worktree.getAheadCount(cId, pPath, session.branch).then(count => {
            setShowResolveModal({
              sessionId: session.id,
              name: session.name,
              branch: session.branch,
              aheadCount: count
            })
          })
        }
      }
    })
    return () => { unsubRequest(); unsubStart(); unsubStop() }
  }, [])

  // ─── Worktree session handlers ───────────────────────────────────
  const handleCreateWorktreeSession = useCallback(async (name: string) => {
    const cId = useProjectStore.getState().containerId
    const pPath = useProjectStore.getState().currentProjectPath
    if (!cId || !pPath) return
    try {
      const session = await window.api.worktree.create(cId, pPath, name)

      const tab = createTerminalTab(pPath, cId)
      tab.name = name
      tab.config.worktreeSessionId = session.id
      tab.config.worktreePath = session.worktreePath
      addSession(tab.config.terminalId!, tab.name)

      window.api.worktree.setActive(session.id, tab.config.terminalId!)
      await useWorktreeStore.getState().refresh(cId, pPath)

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

      // Close the original terminal tab where cctree was typed
      const origTermId = showSessionPicker?.terminalId
      if (origTermId) {
        setRoot((prev) => {
          const tree = cloneNode(prev)
          for (const pane of allPanes(tree)) {
            const origTab = pane.tabs.find(t => t.config.terminalId === origTermId)
            if (origTab) {
              removeSession(origTermId)
              pane.tabs = pane.tabs.filter(t => t !== origTab)
              if (pane.tabs.length > 0 && pane.activeTabId === origTab.id) {
                pane.activeTabId = pane.tabs[pane.tabs.length - 1].id
              }
              break
            }
          }
          return tree
        })
      }

      setShowSessionPicker(null)
    } catch (err) {
      console.error('Failed to create worktree session:', err)
    }
  }, [addSession, removeSession, showSessionPicker])

  const handleResumeWorktreeSession = useCallback(async (sessionId: string) => {
    const cId = useProjectStore.getState().containerId
    const pPath = useProjectStore.getState().currentProjectPath
    if (!cId || !pPath) return
    const sessions = useWorktreeStore.getState().sessions
    const session = sessions.find(s => s.id === sessionId)
    if (!session) return
    try {
      const tab = createTerminalTab(pPath, cId)
      tab.name = session.name
      tab.config.worktreeSessionId = session.id
      tab.config.worktreePath = session.worktreePath
      addSession(tab.config.terminalId!, tab.name)

      window.api.worktree.setActive(session.id, tab.config.terminalId!)
      await useWorktreeStore.getState().refresh(cId, pPath)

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

      // Close the original terminal tab where cctree was typed
      const origTermId = showSessionPicker?.terminalId
      if (origTermId) {
        setRoot((prev) => {
          const tree = cloneNode(prev)
          for (const pane of allPanes(tree)) {
            const origTab = pane.tabs.find(t => t.config.terminalId === origTermId)
            if (origTab) {
              removeSession(origTermId)
              pane.tabs = pane.tabs.filter(t => t !== origTab)
              if (pane.tabs.length > 0 && pane.activeTabId === origTab.id) {
                pane.activeTabId = pane.tabs[pane.tabs.length - 1].id
              }
              break
            }
          }
          return tree
        })
      }

      setShowSessionPicker(null)
    } catch (err) {
      console.error('Failed to resume worktree session:', err)
    }
  }, [addSession, removeSession, showSessionPicker])

  const handleResolve = useCallback(async (action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep') => {
    if (!showResolveModal) return
    await window.api.worktree.resolve(showResolveModal.sessionId, action)
    setShowResolveModal(null)
    const cId = useProjectStore.getState().containerId
    const pPath = useProjectStore.getState().currentProjectPath
    if (cId && pPath) {
      await useWorktreeStore.getState().refresh(cId, pPath)
    }
  }, [showResolveModal])

  // ─── Worktree terminal auto-init ────────────────────────────────
  const worktreeInitDone = useRef<Set<string>>(new Set())
  useEffect(() => {
    for (const pane of allPanes(root)) {
      for (const tab of pane.tabs) {
        if (tab.config.worktreePath && tab.config.terminalId && !worktreeInitDone.current.has(tab.id)) {
          worktreeInitDone.current.add(tab.id)
          setTimeout(() => {
            window.api.terminal.write(tab.config.terminalId!, `cd ${tab.config.worktreePath} && cc\n`)
          }, 800)
        }
      }
    }
  }, [root])

  // ─── Drag state ──────────────────────────────────────────────────
  const dragSource = useRef<{ paneId: string; tabIndex: number; groupKey?: string } | null>(null)
  const [dragOverTab, setDragOverTab] = useState<{ paneId: string; tabIndex: number; side: 'left' | 'right' } | null>(null)
  const [dropZone, setDropZone] = useState<{ paneId: string; zone: DropZone } | null>(null)
  const [dragOverGroup, setDragOverGroup] = useState<{ paneId: string; groupKey: string } | null>(null)

  const clearDrag = useCallback(() => {
    dragSource.current = null
    setDragOverTab(null)
    setDropZone(null)
    setDragOverGroup(null)
    document.querySelectorAll('.dock-tab.dragging, .dock-tab-group-header.dragging').forEach((el) => el.classList.remove('dragging'))
  }, [])

  // ─── Tab groups + rename ──────────────────────────────────────────
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [tabCtxMenu, setTabCtxMenu] = useState<{ x: number; y: number; paneId: string; tabId: string } | null>(null)

  const toggleGroup = (groupKey: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev)
      if (next.has(groupKey)) next.delete(groupKey)
      else next.add(groupKey)
      return next
    })
  }

  const startRename = (tabId: string, currentName: string) => {
    setRenamingTabId(tabId)
    setRenameValue(currentName)
  }

  const commitRename = () => {
    if (!renamingTabId || !renameValue.trim()) { setRenamingTabId(null); return }
    const trimmed = renameValue.trim()
    const tabId = renamingTabId
    setRoot(prev => {
      for (const pane of allPanes(prev)) {
        const tab = pane.tabs.find(t => t.id === tabId)
        if (tab && tab.name === trimmed) return prev // no-op, same reference
      }
      const tree = cloneNode(prev)
      for (const pane of allPanes(tree)) {
        const tab = pane.tabs.find(t => t.id === tabId)
        if (tab) { tab.name = trimmed; tab.config.renamed = 'true'; break }
      }
      return tree
    })
    setRenamingTabId(null)
  }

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

      let movedTabs: TabInfo[]
      if (src.groupKey) {
        movedTabs = extractGroupTabs(srcPane, src.groupKey)
      } else {
        const [movedTab] = srcPane.tabs.splice(src.tabIndex, 1)
        movedTabs = [movedTab]
      }
      if (srcPane.tabs.length > 0 && !srcPane.tabs.find(t => t.id === srcPane.activeTabId)) {
        srcPane.activeTabId = srcPane.tabs[0].id
      }

      if (dz.zone === 'center') {
        const tgtPane = findPane(tree, targetPaneId)
        if (tgtPane) { tgtPane.tabs.push(...movedTabs); tgtPane.activeTabId = movedTabs[0].id }
      } else {
        const dir: 'horizontal' | 'vertical' = (dz.zone === 'left' || dz.zone === 'right') ? 'horizontal' : 'vertical'
        const tgtPane = findPane(tree, targetPaneId)
        if (tgtPane) {
          const newPane = createPane(movedTabs)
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
      const tgtPane = findPane(tree, targetPaneId)
      if (!tgtPane) return tree

      if (src.groupKey) {
        const targetTab = tgtPane.tabs[targetTabIndex]
        if (!targetTab) return tree
        const movedTabs = extractGroupTabs(srcPane, src.groupKey)
        if (movedTabs.some(t => t.id === targetTab.id)) return prev
        const newTargetIdx = tgtPane.tabs.findIndex(t => t.id === targetTab.id)
        const idx = dropAfter ? newTargetIdx + 1 : newTargetIdx
        tgtPane.tabs.splice(idx, 0, ...movedTabs)
        tgtPane.activeTabId = movedTabs[0].id
      } else {
        // Single tab drag
        const [movedTab] = srcPane.tabs.splice(src.tabIndex, 1)
        let idx = dropAfter ? targetTabIndex + 1 : targetTabIndex
        if (src.paneId === targetPaneId && src.tabIndex < targetTabIndex) idx--
        tgtPane.tabs.splice(idx, 0, movedTab)
        tgtPane.activeTabId = movedTab.id
      }

      if (srcPane.tabs.length > 0 && !srcPane.tabs.find(t => t.id === srcPane.activeTabId)) {
        srcPane.activeTabId = srcPane.tabs[0].id
      }
      if (srcPane.tabs.length === 0) return removePane(tree, srcPane.id) || tree
      return tree
    })
    clearDrag()
  }, [clearDrag])

  const handleGroupHeaderDrop = useCallback((targetPaneId: string, targetGroupKey: string) => {
    const src = dragSource.current
    if (!src?.groupKey || src.groupKey === targetGroupKey) { clearDrag(); return }
    setRoot((prev) => {
      const tree = cloneNode(prev)
      const srcPane = findPane(tree, src.paneId)
      const tgtPane = findPane(tree, targetPaneId)
      if (!srcPane || !tgtPane) return tree
      const movedTabs = extractGroupTabs(srcPane, src.groupKey!)
      const targetIdx = tgtPane.tabs.findIndex(t => tabGroupKey(t) === targetGroupKey)
      tgtPane.tabs.splice(targetIdx >= 0 ? targetIdx : tgtPane.tabs.length, 0, ...movedTabs)
      tgtPane.activeTabId = movedTabs[0].id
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
      return <TerminalComponent id={tab.config.terminalId!} isVisible={isActive} cwd={tab.config.cwd || currentProjectPath || undefined} containerId={tab.config.containerId} containerCwd={tab.config.containerCwd} containerMode={!!tab.config.containerId} />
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
        {(() => {
          // Group tabs by project (cwd) for visual grouping
          const groups: { key: string; label: string; tabs: { tab: TabInfo; idx: number }[] }[] = []
          const groupMap = new Map<string, typeof groups[0]>()
          pane.tabs.forEach((tab, idx) => {
            const key = tabGroupKey(tab)
            const project = key === '__ungrouped__' ? '' : key
            if (!groupMap.has(key)) {
              const group = { key, label: project, tabs: [] as { tab: TabInfo; idx: number }[] }
              groups.push(group)
              groupMap.set(key, group)
            }
            groupMap.get(key)!.tabs.push({ tab, idx })
          })
          const needsGroups = groups.length > 1

          return groups.map((group) => {
            const isCollapsed = collapsedGroups.has(group.key)
            return (
              <div className="dock-tab-group" key={group.key}>
                {needsGroups && group.label && (
                  <div
                    className={`dock-tab-group-header${dragOverGroup?.paneId === pane.id && dragOverGroup.groupKey === group.key ? ' drag-over' : ''}`}
                    draggable
                    onDragStart={(e) => {
                      dragSource.current = { paneId: pane.id, tabIndex: -1, groupKey: group.key }
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', '')
                      ;(e.currentTarget as HTMLElement).classList.add('dragging')
                    }}
                    onDragOver={(e) => {
                      if (!dragSource.current?.groupKey) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      setDragOverGroup(prev => prev?.paneId === pane.id && prev?.groupKey === group.key ? prev : { paneId: pane.id, groupKey: group.key })
                    }}
                    onDragLeave={() => setDragOverGroup(null)}
                    onDrop={(e) => {
                      e.preventDefault()
                      handleGroupHeaderDrop(pane.id, group.key)
                    }}
                    onDragEnd={clearDrag}
                    onClick={() => toggleGroup(group.key)}
                    title={isCollapsed ? 'Expand' : 'Collapse'}
                  >
                    <span className={`dock-tab-group-chevron ${isCollapsed ? '' : 'dock-tab-group-chevron--open'}`}>&#9654;</span>
                    <span className="dock-tab-group-label">{group.label}</span>
                  </div>
                )}
                {!isCollapsed && group.tabs.map(({ tab, idx: ti }) => (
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
                      const side = e.clientX < rect.left + rect.width / 2 ? 'left' as const : 'right' as const
                      setDragOverTab(prev => prev?.paneId === pane.id && prev?.tabIndex === ti && prev?.side === side ? prev : { paneId: pane.id, tabIndex: ti, side })
                    }}
                    onDragLeave={() => setDragOverTab(null)}
                    onDrop={(e) => {
                      e.preventDefault()
                      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                      handleTabBarDrop(pane.id, ti, e.clientX >= rect.left + rect.width / 2)
                    }}
                    onDragEnd={clearDrag}
                    onMouseDown={(e) => {
                      if ((e.target as HTMLElement).closest('.dock-tab-close, .dock-tab-rename-input')) return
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
                    onContextMenu={(e) => {
                      e.preventDefault()
                      setTabCtxMenu({ x: e.clientX, y: e.clientY, paneId: pane.id, tabId: tab.id })
                    }}
                  >
                    {tab.type === 'terminal' && tab.config.terminalId && (
                      <TerminalStatusIndicator terminalId={tab.config.terminalId} />
                    )}
                    {tab.config.worktreePath && (
                      <svg className="dock-tab-worktree-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>
                    )}
                    {renamingTabId === tab.id ? (
                      <input
                        className="dock-tab-rename-input"
                        value={renameValue}
                        size={Math.max(renameValue.length, 1)}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenamingTabId(null) }}
                        onBlur={commitRename}
                        autoFocus
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <span className="dock-tab-name">{needsGroups && tab.config.tabNum && tab.config.renamed !== 'true' && tab.name.match(/^\S+\s\d+$/) ? tab.config.tabNum : tab.name}</span>
                    )}
                    <button className="dock-tab-close" onClick={(e) => { e.stopPropagation(); closeTab(pane.id, tab.id) }}>×</button>
                  </div>
                ))}
              </div>
            )
          })
        })()}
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
      {tabCtxMenu && tabCtxMenu.paneId === pane.id && (() => {
        const tab = pane.tabs.find(t => t.id === tabCtxMenu.tabId)
        if (!tab) return null
        return (
          <ContextMenu
            x={tabCtxMenu.x}
            y={tabCtxMenu.y}
            actions={[
              { label: 'Rename', onClick: () => startRename(tab.id, tab.name) },
              { label: 'Close', onClick: () => closeTab(pane.id, tab.id) },
            ]}
            onClose={() => setTabCtxMenu(null)}
          />
        )
      })()}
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
          setDropZone(prev => prev?.paneId === pane.id && prev?.zone === zone ? prev : { paneId: pane.id, zone })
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

      {showSessionPicker && (
        <SessionPickerModal
          sessions={worktreeSessions}
          onCreateNew={handleCreateWorktreeSession}
          onResume={handleResumeWorktreeSession}
          onCancel={() => setShowSessionPicker(null)}
        />
      )}

      {showResolveModal && (
        <SessionResolveModal
          sessionName={showResolveModal.name}
          branch={showResolveModal.branch}
          aheadCount={showResolveModal.aheadCount}
          onResolve={handleResolve}
        />
      )}
    </div>
  )
}
