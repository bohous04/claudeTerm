# cctree: Git Worktree Sessions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users run isolated Claude Code sessions inside dev containers via `cctree`, each in its own git worktree, with full sidebar visibility and lifecycle management.

**Architecture:** New `WorktreeManager` service in main process handles git worktree CRUD via `docker exec`. PtyManager gets an OSC escape sequence parser to intercept `cctree`/`cc` signals. Renderer gets a Zustand store, sidebar panel, session picker modal, and resolve modal.

**Tech Stack:** Electron IPC, node-pty OSC interception, git worktree CLI, React + Zustand, CSS custom properties

---

## File Map

### New Files
| File | Responsibility |
|------|---------------|
| `src/main/worktree-manager.ts` | WorktreeManager service — worktree CRUD, resolve actions via `docker exec` |
| `src/renderer/stores/worktree-store.ts` | Zustand store for CC sessions + worktree state |
| `src/renderer/components/sidebar/CCSessionsPanel.tsx` | Sidebar panel showing active/dormant sessions |
| `src/renderer/components/sidebar/CCSessionsPanel.css` | Styles for sessions panel |
| `src/renderer/components/modals/SessionPickerModal.tsx` | Modal to create/resume worktree sessions |
| `src/renderer/components/modals/SessionPickerModal.css` | Styles for picker modal |
| `src/renderer/components/modals/SessionResolveModal.tsx` | Modal for merge/rebase/discard/stash/keep |
| `src/renderer/components/modals/SessionResolveModal.css` | Styles for resolve modal |

### Modified Files
| File | Change |
|------|--------|
| `src/main/pty-manager.ts` | OSC parser in data handler, `TERM_ID` env injection |
| `src/main/ipc-handlers.ts` | Instantiate WorktreeManager, register `worktree:*` IPC handlers, emit OSC events |
| `src/preload/types.ts` | Add `WorktreeAPI` interface + types to `ElectronAPI` |
| `src/preload/index.ts` | Add `worktree` namespace IPC bridge |
| `src/renderer/stores/layout-store.ts` | Add `'sessions'` to `SidebarPanel` union |
| `src/renderer/components/layout/Sidebar.tsx` | Import and render `CCSessionsPanel` |
| `src/renderer/components/dock/DockLayout.tsx` | Handle worktree terminal tab creation, OSC event listeners |

---

## Task 1: WorktreeManager Service

**Files:**
- Create: `src/main/worktree-manager.ts`

- [ ] **Step 1: Create the WorktreeManager class with types and constructor**

```typescript
// src/main/worktree-manager.ts
import { execFile } from 'child_process'
import { promisify } from 'util'
import { randomUUID } from 'crypto'

const execFileAsync = promisify(execFile)

export interface WorktreeSession {
  id: string
  name: string
  branch: string
  worktreePath: string
  projectPath: string
  containerId: string
  terminalId: string | null
  status: 'active' | 'dormant'
  createdAt: number
}

export interface ResolveResult {
  success: boolean
  conflicts?: string[]
}

export class WorktreeManager {
  private sessions: Map<string, WorktreeSession> = new Map()

  private async dockerExec(containerId: string, cmd: string[], timeout = 30000): Promise<string> {
    const { stdout } = await execFileAsync('docker', ['exec', containerId, ...cmd], { timeout })
    return stdout.trim()
  }

  private getWorkspacePath(projectPath: string): string {
    const projectName = projectPath.split('/').pop() || 'project'
    return `/workspaces/${projectName}`
  }
}
```

- [ ] **Step 2: Run `npm run build` to verify it compiles**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds (file is not imported yet, so no effect)

- [ ] **Step 3: Add `create` method**

Add to the `WorktreeManager` class after the `getWorkspacePath` method:

```typescript
  async create(containerId: string, projectPath: string, name: string): Promise<WorktreeSession> {
    const workspacePath = this.getWorkspacePath(projectPath)
    const worktreePath = `/workspaces/.worktrees/${name}`
    const branch = `cc/${name}`

    await this.dockerExec(containerId, [
      'bash', '-c',
      `cd ${workspacePath} && git worktree add ${worktreePath} -b ${branch}`
    ])

    const session: WorktreeSession = {
      id: randomUUID(),
      name,
      branch,
      worktreePath,
      projectPath,
      containerId,
      terminalId: null,
      status: 'dormant',
      createdAt: Date.now()
    }
    this.sessions.set(session.id, session)
    return session
  }
```

- [ ] **Step 4: Add `list` method that syncs with git worktree list**

```typescript
  async list(containerId: string, projectPath: string): Promise<WorktreeSession[]> {
    const workspacePath = this.getWorkspacePath(projectPath)

    // Get worktrees from git
    let gitOutput: string
    try {
      gitOutput = await this.dockerExec(containerId, [
        'bash', '-c',
        `cd ${workspacePath} && git worktree list --porcelain`
      ])
    } catch {
      return []
    }

    // Parse porcelain output to find cc/ worktrees
    const worktrees: { path: string; branch: string }[] = []
    let currentPath = ''
    for (const line of gitOutput.split('\n')) {
      if (line.startsWith('worktree ')) {
        currentPath = line.slice(9)
      } else if (line.startsWith('branch refs/heads/cc/') && currentPath.startsWith('/workspaces/.worktrees/')) {
        const branch = line.slice(18) // "refs/heads/cc/name" -> "cc/name"
        worktrees.push({ path: currentPath, branch })
      }
    }

    // Sync in-memory sessions with git reality
    const knownPaths = new Set([...this.sessions.values()].map(s => s.worktreePath))
    for (const wt of worktrees) {
      if (!knownPaths.has(wt.path)) {
        const name = wt.branch.replace('cc/', '')
        const session: WorktreeSession = {
          id: randomUUID(),
          name,
          branch: wt.branch,
          worktreePath: wt.path,
          projectPath,
          containerId,
          terminalId: null,
          status: 'dormant',
          createdAt: Date.now()
        }
        this.sessions.set(session.id, session)
      }
    }

    // Remove sessions whose worktrees no longer exist
    const gitPaths = new Set(worktrees.map(w => w.path))
    for (const [id, session] of this.sessions) {
      if (session.projectPath === projectPath && !gitPaths.has(session.worktreePath)) {
        this.sessions.delete(id)
      }
    }

    return [...this.sessions.values()].filter(s => s.projectPath === projectPath)
  }
```

- [ ] **Step 5: Add `setActive`, `setDormant`, and `remove` methods**

```typescript
  setActive(sessionId: string, terminalId: string): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.status = 'active'
      session.terminalId = terminalId
    }
  }

  setDormant(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.status = 'dormant'
      session.terminalId = null
    }
  }

  getSession(sessionId: string): WorktreeSession | undefined {
    return this.sessions.get(sessionId)
  }

  getSessionByTerminalId(terminalId: string): WorktreeSession | undefined {
    return [...this.sessions.values()].find(s => s.terminalId === terminalId)
  }

  async remove(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return
    try {
      await this.dockerExec(session.containerId, [
        'bash', '-c',
        `cd ${this.getWorkspacePath(session.projectPath)} && git worktree remove ${session.worktreePath} --force && git branch -D ${session.branch}`
      ])
    } catch {
      // Worktree may already be gone
    }
    this.sessions.delete(sessionId)
  }
```

- [ ] **Step 6: Add `resolve` method for merge/rebase/discard/stash/keep**

```typescript
  async resolve(sessionId: string, action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep'): Promise<ResolveResult> {
    const session = this.sessions.get(sessionId)
    if (!session) return { success: false }
    const cid = session.containerId
    const workspacePath = this.getWorkspacePath(session.projectPath)

    if (action === 'keep') {
      this.setDormant(sessionId)
      return { success: true }
    }

    if (action === 'discard') {
      await this.remove(sessionId)
      return { success: true }
    }

    if (action === 'stash') {
      try {
        await this.dockerExec(cid, [
          'bash', '-c',
          `cd ${session.worktreePath} && git add -A && git stash push -m "cctree: ${session.name}"`
        ])
        await this.remove(sessionId)
        return { success: true }
      } catch {
        return { success: false }
      }
    }

    // merge or rebase
    try {
      if (action === 'merge') {
        await this.dockerExec(cid, [
          'bash', '-c',
          `cd ${workspacePath} && git merge ${session.branch}`
        ])
      } else {
        // rebase: rebase worktree branch onto main, then fast-forward main
        const mainBranch = await this.dockerExec(cid, [
          'bash', '-c',
          `cd ${workspacePath} && git rev-parse --abbrev-ref HEAD`
        ])
        await this.dockerExec(cid, [
          'bash', '-c',
          `cd ${session.worktreePath} && git rebase ${mainBranch}`
        ])
        await this.dockerExec(cid, [
          'bash', '-c',
          `cd ${workspacePath} && git merge --ff-only ${session.branch}`
        ])
      }
      await this.remove(sessionId)
      return { success: true }
    } catch (err: any) {
      // Parse conflict file list from stderr/stdout
      const conflicts: string[] = []
      const output = err.stderr || err.stdout || ''
      for (const line of output.split('\n')) {
        if (line.startsWith('CONFLICT') || line.includes('Merge conflict in')) {
          const match = line.match(/(?:CONFLICT.*?:\s*|Merge conflict in\s*)(.+)/)
          if (match) conflicts.push(match[1].trim())
        }
      }
      return { success: false, conflicts }
    }
  }
```

- [ ] **Step 7: Add `getAheadCount` helper and `listProjects` method**

```typescript
  async getAheadCount(containerId: string, projectPath: string, branch: string): Promise<number> {
    const workspacePath = this.getWorkspacePath(projectPath)
    try {
      const mainBranch = await this.dockerExec(containerId, [
        'bash', '-c',
        `cd ${workspacePath} && git rev-parse --abbrev-ref HEAD`
      ])
      const output = await this.dockerExec(containerId, [
        'bash', '-c',
        `cd ${workspacePath} && git rev-list --count ${mainBranch}..${branch}`
      ])
      return parseInt(output, 10) || 0
    } catch {
      return 0
    }
  }

  listProjects(): { projectPath: string; projectName: string; containerId: string }[] {
    const projects = new Map<string, { projectPath: string; projectName: string; containerId: string }>()
    for (const session of this.sessions.values()) {
      if (!projects.has(session.projectPath)) {
        projects.set(session.projectPath, {
          projectPath: session.projectPath,
          projectName: session.projectPath.split('/').pop() || 'project',
          containerId: session.containerId
        })
      }
    }
    return [...projects.values()]
  }
```

- [ ] **Step 8: Commit**

```bash
git add src/main/worktree-manager.ts
git commit -m "feat(worktree): add WorktreeManager service for git worktree session management"
```

---

## Task 2: IPC Types and Preload Bridge

**Files:**
- Modify: `src/preload/types.ts:228-245`
- Modify: `src/preload/index.ts:1-197`

- [ ] **Step 1: Add WorktreeSession and WorktreeAPI types to `types.ts`**

In `src/preload/types.ts`, add before the `ElectronAPI` interface (before line 228):

```typescript
export interface WorktreeSession {
  id: string
  name: string
  branch: string
  worktreePath: string
  projectPath: string
  containerId: string
  terminalId: string | null
  status: 'active' | 'dormant'
  createdAt: number
}

export interface ResolveResult {
  success: boolean
  conflicts?: string[]
}

export interface WorktreeAPI {
  list: (containerId: string, projectPath: string) => Promise<WorktreeSession[]>
  create: (containerId: string, projectPath: string, name: string) => Promise<WorktreeSession>
  resolve: (sessionId: string, action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep') => Promise<ResolveResult>
  remove: (sessionId: string) => Promise<void>
  setActive: (sessionId: string, terminalId: string) => void
  setDormant: (sessionId: string) => void
  getAheadCount: (containerId: string, projectPath: string, branch: string) => Promise<number>
  listProjects: () => Promise<{ projectPath: string; projectName: string; containerId: string }[]>
  onSessionRequest: (callback: (terminalId: string, pid: string) => void) => () => void
  onCCStart: (callback: (terminalId: string) => void) => () => void
  onCCStop: (callback: (terminalId: string) => void) => () => void
}
```

- [ ] **Step 2: Add `worktree` to the `ElectronAPI` interface**

In `src/preload/types.ts`, add `worktree: WorktreeAPI` to the `ElectronAPI` interface:

```typescript
export interface ElectronAPI {
  terminal: TerminalAPI
  window: WindowAPI
  clipboard: ClipboardAPI
  file: FileAPI
  git: GitAPI
  repo: RepoAPI
  config: ConfigAPI
  sync: SyncAPI
  container: ContainerAPI
  cleanup: CleanupAPI
  worktree: WorktreeAPI
}
```

- [ ] **Step 3: Add worktree bridge to `index.ts`**

In `src/preload/index.ts`, add the `worktree` namespace after the `cleanup` namespace (before the closing `}` of `const api`):

```typescript
  worktree: {
    list: (containerId, projectPath) =>
      ipcRenderer.invoke('worktree:list', containerId, projectPath),
    create: (containerId, projectPath, name) =>
      ipcRenderer.invoke('worktree:create', containerId, projectPath, name),
    resolve: (sessionId, action) =>
      ipcRenderer.invoke('worktree:resolve', sessionId, action),
    remove: (sessionId) =>
      ipcRenderer.invoke('worktree:remove', sessionId),
    setActive: (sessionId, terminalId) =>
      ipcRenderer.send('worktree:setActive', sessionId, terminalId),
    setDormant: (sessionId) =>
      ipcRenderer.send('worktree:setDormant', sessionId),
    getAheadCount: (containerId, projectPath, branch) =>
      ipcRenderer.invoke('worktree:getAheadCount', containerId, projectPath, branch),
    listProjects: () =>
      ipcRenderer.invoke('worktree:listProjects'),
    onSessionRequest: (callback) => {
      const handler = (_: any, terminalId: string, pid: string) => callback(terminalId, pid)
      ipcRenderer.on('worktree:sessionRequest', handler)
      return () => { ipcRenderer.removeListener('worktree:sessionRequest', handler) }
    },
    onCCStart: (callback) => {
      const handler = (_: any, terminalId: string) => callback(terminalId)
      ipcRenderer.on('worktree:ccStart', handler)
      return () => { ipcRenderer.removeListener('worktree:ccStart', handler) }
    },
    onCCStop: (callback) => {
      const handler = (_: any, terminalId: string) => callback(terminalId)
      ipcRenderer.on('worktree:ccStop', handler)
      return () => { ipcRenderer.removeListener('worktree:ccStop', handler) }
    }
  }
```

- [ ] **Step 4: Run `npm run build` to verify types compile**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add src/preload/types.ts src/preload/index.ts
git commit -m "feat(worktree): add WorktreeAPI types and preload bridge"
```

---

## Task 3: IPC Handlers for Worktree

**Files:**
- Modify: `src/main/ipc-handlers.ts:1-419`

- [ ] **Step 1: Import WorktreeManager and instantiate it**

In `src/main/ipc-handlers.ts`, add the import after the existing imports (after line 8):

```typescript
import { WorktreeManager } from './worktree-manager'
```

Add instantiation after `cleanupScheduler` (after line 18):

```typescript
const worktreeManager = new WorktreeManager()
```

- [ ] **Step 2: Register worktree IPC handlers**

Add inside `registerIpcHandlers()`, before the cleanup handlers section (before line 383):

```typescript
  // Worktree handlers
  ipcMain.handle('worktree:list', (_, containerId: string, projectPath: string) => {
    return worktreeManager.list(containerId, projectPath)
  })

  ipcMain.handle('worktree:create', (_, containerId: string, projectPath: string, name: string) => {
    return worktreeManager.create(containerId, projectPath, name)
  })

  ipcMain.handle('worktree:resolve', (_, sessionId: string, action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep') => {
    return worktreeManager.resolve(sessionId, action)
  })

  ipcMain.handle('worktree:remove', (_, sessionId: string) => {
    return worktreeManager.remove(sessionId)
  })

  ipcMain.on('worktree:setActive', (_, sessionId: string, terminalId: string) => {
    worktreeManager.setActive(sessionId, terminalId)
  })

  ipcMain.on('worktree:setDormant', (_, sessionId: string) => {
    worktreeManager.setDormant(sessionId)
  })

  ipcMain.handle('worktree:getAheadCount', (_, containerId: string, projectPath: string, branch: string) => {
    return worktreeManager.getAheadCount(containerId, projectPath, branch)
  })

  ipcMain.handle('worktree:listProjects', () => {
    return worktreeManager.listProjects()
  })
```

- [ ] **Step 3: Export worktreeManager**

Update the export at the bottom of the file (line 419):

```typescript
export { ptyManager, containerManager, worktreeManager }
```

- [ ] **Step 4: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add src/main/ipc-handlers.ts
git commit -m "feat(worktree): register worktree IPC handlers in main process"
```

---

## Task 4: OSC Parser in PtyManager

**Files:**
- Modify: `src/main/pty-manager.ts:1-112`
- Modify: `src/main/ipc-handlers.ts` (wire up OSC events)

- [ ] **Step 1: Add OSC parsing to PtyManager**

In `src/main/pty-manager.ts`, add a type for the OSC callback and update the class:

After the imports (line 2), add:

```typescript
export type OscEvent =
  | { type: 'cctree-request'; terminalId: string; pid: string }
  | { type: 'cc-start'; terminalId: string }
  | { type: 'cc-stop'; terminalId: string }
```

Add a private field and setter to the class (after line 10):

```typescript
  private onOsc: ((event: OscEvent) => void) | null = null

  setOscHandler(handler: (event: OscEvent) => void): void {
    this.onOsc = handler
  }

  private parseAndStripOsc(data: string, terminalId: string): string {
    const oscRegex = /\x1b\]7777;([^;]+);([^\x07]*)\x07/g
    let stripped = data
    let match: RegExpExecArray | null
    while ((match = oscRegex.exec(data)) !== null) {
      const command = match[1]
      const payload = match[2]
      if (command === 'cctree-request') {
        this.onOsc?.({ type: 'cctree-request', terminalId, pid: payload })
      } else if (command === 'cc-start') {
        this.onOsc?.({ type: 'cc-start', terminalId })
      } else if (command === 'cc-stop') {
        this.onOsc?.({ type: 'cc-stop', terminalId })
      }
    }
    stripped = data.replace(oscRegex, '')
    return stripped
  }
```

- [ ] **Step 2: Update the `create` method to use OSC parsing and inject TERM_ID**

Replace the data handler (lines 74-76) with:

```typescript
    const onDataDisposable = pty.onData((data) => {
      const filtered = containerId ? this.parseAndStripOsc(data, id) : data
      if (filtered) onData?.(filtered)
    })
```

Update the container alias injection block (lines 61-71) to include `TERM_ID` and the updated `cc`/`cctree` aliases:

```typescript
    if (containerId) {
      const projectName = cwd ? cwd.split('/').pop() : ''
      const workDir = projectName ? `/workspaces/${projectName}` : ''
      setTimeout(() => {
        const cmds = [
          `export TERM_ID="${id}"`,
          `alias cc='echo -ne "\\x1b]7777;cc-start;\\x07" && su -l claudeuser -c "claude --dangerously-skip-permissions" ; echo -ne "\\x1b]7777;cc-stop;\\x07"'`,
          `alias cctree='echo -ne "\\x1b]7777;cctree-request;$$\\x07" && sleep 999999'`,
          ...(workDir ? [`cd ${workDir} 2>/dev/null`] : []),
          'clear'
        ]
        pty.write(cmds.join('\n') + '\n')
      }, 500)
    }
```

- [ ] **Step 3: Wire up OSC events in ipc-handlers.ts**

In `src/main/ipc-handlers.ts`, inside `registerIpcHandlers()`, add after the worktree handlers section:

```typescript
  // Wire up OSC events from PTY to renderer
  ptyManager.setOscHandler((event) => {
    if (mainWindow.isDestroyed()) return
    if (event.type === 'cctree-request') {
      mainWindow.webContents.send('worktree:sessionRequest', event.terminalId, event.pid)
    } else if (event.type === 'cc-start') {
      mainWindow.webContents.send('worktree:ccStart', event.terminalId)
    } else if (event.type === 'cc-stop') {
      mainWindow.webContents.send('worktree:ccStop', event.terminalId)
    }
  })
```

- [ ] **Step 4: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add src/main/pty-manager.ts src/main/ipc-handlers.ts
git commit -m "feat(worktree): add OSC sequence parser for cctree/cc session tracking"
```

---

## Task 5: Worktree Zustand Store

**Files:**
- Create: `src/renderer/stores/worktree-store.ts`

- [ ] **Step 1: Create the worktree store**

```typescript
// src/renderer/stores/worktree-store.ts
import { create } from 'zustand'
import type { WorktreeSession } from '../../preload/types'

interface CCSession {
  terminalId: string
  isWorktree: boolean
  sessionId: string | null // null for main checkout CC sessions
}

interface WorktreeState {
  sessions: WorktreeSession[]
  ccSessions: CCSession[]
  viewingProjectPath: string | null

  setSessions: (sessions: WorktreeSession[]) => void
  addCCSession: (terminalId: string, isWorktree: boolean, sessionId: string | null) => void
  removeCCSession: (terminalId: string) => void
  setViewingProjectPath: (path: string | null) => void
  refresh: (containerId: string, projectPath: string) => Promise<void>
}

export const useWorktreeStore = create<WorktreeState>((set) => ({
  sessions: [],
  ccSessions: [],
  viewingProjectPath: null,

  setSessions: (sessions) => set({ sessions }),

  addCCSession: (terminalId, isWorktree, sessionId) =>
    set((s) => ({
      ccSessions: [...s.ccSessions.filter(c => c.terminalId !== terminalId), { terminalId, isWorktree, sessionId }]
    })),

  removeCCSession: (terminalId) =>
    set((s) => ({
      ccSessions: s.ccSessions.filter(c => c.terminalId !== terminalId)
    })),

  setViewingProjectPath: (path) => set({ viewingProjectPath: path }),

  refresh: async (containerId, projectPath) => {
    try {
      const sessions = await window.api.worktree.list(containerId, projectPath)
      set({ sessions })
    } catch {
      set({ sessions: [] })
    }
  }
}))
```

- [ ] **Step 2: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add src/renderer/stores/worktree-store.ts
git commit -m "feat(worktree): add Zustand store for worktree and CC session state"
```

---

## Task 6: Session Picker Modal

**Files:**
- Create: `src/renderer/components/modals/SessionPickerModal.tsx`
- Create: `src/renderer/components/modals/SessionPickerModal.css`

- [ ] **Step 1: Create the SessionPickerModal component**

```typescript
// src/renderer/components/modals/SessionPickerModal.tsx
import { useState } from 'react'
import type { WorktreeSession } from '../../../preload/types'
import './SessionPickerModal.css'

interface Props {
  sessions: WorktreeSession[]
  onCreateNew: (name: string) => void
  onResume: (sessionId: string) => void
  onCancel: () => void
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

const BRANCH_NAME_REGEX = /^[a-zA-Z0-9._-]+$/

export function SessionPickerModal({ sessions, onCreateNew, onResume, onCancel }: Props) {
  const dormant = sessions.filter(s => s.status === 'dormant')
  const [showCreate, setShowCreate] = useState(dormant.length === 0)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  const existingNames = new Set(sessions.map(s => s.name))

  const handleCreate = () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Name is required')
      return
    }
    if (!BRANCH_NAME_REGEX.test(trimmed)) {
      setError('Use only letters, numbers, dots, dashes, underscores')
      return
    }
    if (existingNames.has(trimmed)) {
      setError('A session with this name already exists')
      return
    }
    onCreateNew(trimmed)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleCreate()
    if (e.key === 'Escape') onCancel()
  }

  return (
    <div className="session-picker-overlay" onClick={onCancel}>
      <div className="session-picker-card" onClick={e => e.stopPropagation()}>
        <div className="session-picker-title">Worktree Session</div>

        {!showCreate && dormant.length > 0 && (
          <>
            <div className="session-picker-subtitle">Resume an existing session</div>
            <div className="session-picker-list">
              {dormant.map(s => (
                <button
                  key={s.id}
                  className="session-picker-item"
                  onClick={() => onResume(s.id)}
                >
                  <span className="session-picker-item-name">{s.name}</span>
                  <span className="session-picker-item-meta">
                    {s.branch} &middot; {timeAgo(s.createdAt)}
                  </span>
                </button>
              ))}
            </div>
            <button
              className="session-picker-create-btn"
              onClick={() => setShowCreate(true)}
            >
              + Create new session
            </button>
          </>
        )}

        {showCreate && (
          <>
            <div className="session-picker-subtitle">What are you working on?</div>
            <input
              className="session-picker-input"
              placeholder="fix-auth-bug"
              value={name}
              onChange={e => { setName(e.target.value); setError('') }}
              onKeyDown={handleKeyDown}
              autoFocus
            />
            {error && <div className="session-picker-error">{error}</div>}
            <div className="session-picker-actions">
              {dormant.length > 0 && (
                <button className="session-picker-back-btn" onClick={() => setShowCreate(false)}>
                  Back
                </button>
              )}
              <button className="session-picker-go-btn" onClick={handleCreate}>
                Create &amp; Start
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Create the CSS**

```css
/* src/renderer/components/modals/SessionPickerModal.css */
.session-picker-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.session-picker-card {
  display: flex;
  flex-direction: column;
  width: 380px;
  max-height: 480px;
  padding: 24px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 12px;
}

.session-picker-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 4px;
}

.session-picker-subtitle {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  margin-bottom: 12px;
}

.session-picker-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 240px;
  overflow-y: auto;
  margin-bottom: 12px;
}

.session-picker-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 8px 12px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  cursor: pointer;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  text-align: left;
  width: 100%;
}

.session-picker-item:hover {
  border-color: var(--accent-primary);
}

.session-picker-item-name {
  font-weight: 600;
}

.session-picker-item-meta {
  font-size: 11px;
  color: var(--text-secondary);
  margin-top: 2px;
}

.session-picker-create-btn {
  padding: 8px;
  background: none;
  border: 1px dashed var(--border-color);
  border-radius: 6px;
  color: var(--accent-primary);
  cursor: pointer;
  font-size: var(--font-size-sm);
  width: 100%;
}

.session-picker-create-btn:hover {
  border-color: var(--accent-primary);
}

.session-picker-input {
  padding: 8px 12px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  outline: none;
  width: 100%;
  box-sizing: border-box;
}

.session-picker-input:focus {
  border-color: var(--accent-primary);
}

.session-picker-error {
  font-size: 11px;
  color: #e85050;
  margin-top: 4px;
}

.session-picker-actions {
  display: flex;
  gap: 8px;
  margin-top: 16px;
  justify-content: flex-end;
}

.session-picker-back-btn,
.session-picker-go-btn {
  padding: 6px 16px;
  border-radius: 6px;
  font-size: var(--font-size-sm);
  cursor: pointer;
  border: 1px solid var(--border-color);
}

.session-picker-back-btn {
  background: var(--bg-primary);
  color: var(--text-secondary);
}

.session-picker-go-btn {
  background: var(--accent-primary);
  color: var(--bg-primary);
  border-color: var(--accent-primary);
  font-weight: 600;
}

.session-picker-go-btn:hover {
  opacity: 0.9;
}
```

- [ ] **Step 3: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 4: Commit**

```bash
git add src/renderer/components/modals/SessionPickerModal.tsx src/renderer/components/modals/SessionPickerModal.css
git commit -m "feat(worktree): add session picker modal for create/resume"
```

---

## Task 7: Session Resolve Modal

**Files:**
- Create: `src/renderer/components/modals/SessionResolveModal.tsx`
- Create: `src/renderer/components/modals/SessionResolveModal.css`

- [ ] **Step 1: Create the SessionResolveModal component**

```typescript
// src/renderer/components/modals/SessionResolveModal.tsx
import { useState } from 'react'
import './SessionResolveModal.css'

interface Props {
  sessionName: string
  branch: string
  aheadCount: number
  onResolve: (action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep') => void
}

export function SessionResolveModal({ sessionName, branch, aheadCount, onResolve }: Props) {
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="resolve-overlay" onClick={() => onResolve('keep')}>
      <div className="resolve-card" onClick={e => e.stopPropagation()}>
        <div className="resolve-title">Session "{sessionName}" ended</div>
        <div className="resolve-meta">
          Branch <code>{branch}</code> has {aheadCount} commit{aheadCount !== 1 ? 's' : ''} ahead of main.
        </div>

        {confirming ? (
          <div className="resolve-confirm">
            <div className="resolve-confirm-text">This will delete all changes. Are you sure?</div>
            <div className="resolve-confirm-actions">
              <button className="resolve-btn resolve-btn-secondary" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button className="resolve-btn resolve-btn-danger" onClick={() => onResolve('discard')}>
                Discard
              </button>
            </div>
          </div>
        ) : (
          <div className="resolve-actions">
            <button className="resolve-btn resolve-btn-primary" onClick={() => onResolve('merge')}>
              Merge
            </button>
            <button className="resolve-btn resolve-btn-primary" onClick={() => onResolve('rebase')}>
              Rebase
            </button>
            <button className="resolve-btn resolve-btn-danger" onClick={() => setConfirming(true)}>
              Discard
            </button>
            <button className="resolve-btn resolve-btn-secondary" onClick={() => onResolve('stash')}>
              Stash
            </button>
            <button className="resolve-btn resolve-btn-secondary" onClick={() => onResolve('keep')}>
              Keep
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Create the CSS**

```css
/* src/renderer/components/modals/SessionResolveModal.css */
.resolve-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.resolve-card {
  display: flex;
  flex-direction: column;
  width: 400px;
  padding: 24px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 12px;
}

.resolve-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 8px;
}

.resolve-meta {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  margin-bottom: 20px;
}

.resolve-meta code {
  color: var(--accent-primary);
  font-family: inherit;
}

.resolve-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.resolve-btn {
  padding: 8px 16px;
  border-radius: 6px;
  font-size: var(--font-size-sm);
  cursor: pointer;
  border: 1px solid var(--border-color);
  font-weight: 600;
}

.resolve-btn-primary {
  background: var(--accent-primary);
  color: var(--bg-primary);
  border-color: var(--accent-primary);
}

.resolve-btn-primary:hover {
  opacity: 0.9;
}

.resolve-btn-secondary {
  background: var(--bg-primary);
  color: var(--text-secondary);
}

.resolve-btn-secondary:hover {
  border-color: var(--text-secondary);
}

.resolve-btn-danger {
  background: none;
  color: #e85050;
  border-color: #e85050;
}

.resolve-btn-danger:hover {
  background: #e85050;
  color: white;
}

.resolve-confirm {
  padding: 12px;
  background: var(--bg-primary);
  border: 1px solid #e85050;
  border-radius: 6px;
}

.resolve-confirm-text {
  font-size: var(--font-size-sm);
  color: #e85050;
  margin-bottom: 12px;
}

.resolve-confirm-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
```

- [ ] **Step 3: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 4: Commit**

```bash
git add src/renderer/components/modals/SessionResolveModal.tsx src/renderer/components/modals/SessionResolveModal.css
git commit -m "feat(worktree): add session resolve modal for merge/rebase/discard/stash/keep"
```

---

## Task 8: Sidebar CC Sessions Panel

**Files:**
- Create: `src/renderer/components/sidebar/CCSessionsPanel.tsx`
- Create: `src/renderer/components/sidebar/CCSessionsPanel.css`
- Modify: `src/renderer/stores/layout-store.ts:1-34`
- Modify: `src/renderer/components/layout/Sidebar.tsx:1-46`

- [ ] **Step 1: Add 'sessions' to the SidebarPanel type**

In `src/renderer/stores/layout-store.ts`, update the type on line 3:

```typescript
export type SidebarPanel = 'repos' | 'files' | 'git' | 'containers' | 'skills' | 'settings' | 'sessions'
```

- [ ] **Step 2: Create the CCSessionsPanel component**

```typescript
// src/renderer/components/sidebar/CCSessionsPanel.tsx
import { useState, useEffect, useCallback } from 'react'
import { useWorktreeStore } from '../../stores/worktree-store'
import { useProjectStore } from '../../stores/project-store'
import { ContextMenu, type ContextMenuAction } from '../explorer/ContextMenu'
import './CCSessionsPanel.css'

function timeAgo(ts: number): string {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function CCSessionsPanel() {
  const sessions = useWorktreeStore((s) => s.sessions)
  const ccSessions = useWorktreeStore((s) => s.ccSessions)
  const viewingProjectPath = useWorktreeStore((s) => s.viewingProjectPath)
  const setViewingProjectPath = useWorktreeStore((s) => s.setViewingProjectPath)
  const refresh = useWorktreeStore((s) => s.refresh)
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)
  const containerId = useProjectStore((s) => s.containerId)

  const [projects, setProjects] = useState<{ projectPath: string; projectName: string; containerId: string }[]>([])
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; sessionId: string } | null>(null)

  // Default to current project
  useEffect(() => {
    if (!viewingProjectPath && currentProjectPath) {
      setViewingProjectPath(currentProjectPath)
    }
  }, [currentProjectPath, viewingProjectPath, setViewingProjectPath])

  // Refresh on mount and periodically
  useEffect(() => {
    if (!containerId || !viewingProjectPath) return
    refresh(containerId, viewingProjectPath)
    const interval = setInterval(() => refresh(containerId, viewingProjectPath), 5000)
    return () => clearInterval(interval)
  }, [containerId, viewingProjectPath, refresh])

  // Fetch project list
  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const list = await window.api.worktree.listProjects()
        setProjects(list)
      } catch {
        setProjects([])
      }
    }
    fetchProjects()
    const interval = setInterval(fetchProjects, 10000)
    return () => clearInterval(interval)
  }, [])

  // Main checkout CC sessions (not in a worktree)
  const mainCCSessions = ccSessions.filter(c => !c.isWorktree)

  const handleContextMenu = useCallback((e: React.MouseEvent, sessionId: string) => {
    e.preventDefault()
    setCtxMenu({ x: e.clientX, y: e.clientY, sessionId })
  }, [])

  const ctxActions: ContextMenuAction[] = ctxMenu ? [
    { label: 'Merge to main', action: async () => { await window.api.worktree.resolve(ctxMenu.sessionId, 'merge'); if (containerId && viewingProjectPath) refresh(containerId, viewingProjectPath) } },
    { label: 'Rebase onto main', action: async () => { await window.api.worktree.resolve(ctxMenu.sessionId, 'rebase'); if (containerId && viewingProjectPath) refresh(containerId, viewingProjectPath) } },
    { label: 'Stash changes', action: async () => { await window.api.worktree.resolve(ctxMenu.sessionId, 'stash'); if (containerId && viewingProjectPath) refresh(containerId, viewingProjectPath) } },
    { label: 'Delete worktree', action: async () => { await window.api.worktree.remove(ctxMenu.sessionId); if (containerId && viewingProjectPath) refresh(containerId, viewingProjectPath) } },
  ] : []

  return (
    <div className="cc-sessions-panel">
      {mainCCSessions.length === 0 && sessions.length === 0 && (
        <div className="cc-sessions-empty">
          No active CC sessions. Type <code>cc</code> or <code>cctree</code> in a container terminal.
        </div>
      )}

      {mainCCSessions.map(cc => (
        <div key={cc.terminalId} className="cc-session-row">
          <span className="cc-session-indicator active" />
          <span className="cc-session-name">main checkout</span>
          <span className="cc-session-meta">terminal</span>
        </div>
      ))}

      {sessions.map(s => (
        <div
          key={s.id}
          className={`cc-session-row ${s.status === 'dormant' ? 'dormant' : ''}`}
          onContextMenu={e => handleContextMenu(e, s.id)}
        >
          <span className={`cc-session-indicator ${s.status}`} />
          <span className="cc-session-name">{s.name}</span>
          <span className="cc-session-meta">
            {s.status === 'active' ? 'running' : timeAgo(s.createdAt)}
          </span>
        </div>
      ))}

      {projects.length > 1 && (
        <div className="cc-sessions-project-switch">
          <select
            value={viewingProjectPath || ''}
            onChange={e => setViewingProjectPath(e.target.value)}
          >
            {projects.map(p => (
              <option key={p.projectPath} value={p.projectPath}>
                {p.projectName}
              </option>
            ))}
          </select>
        </div>
      )}

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          actions={ctxActions}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  )
}
```

- [ ] **Step 3: Create the CSS**

```css
/* src/renderer/components/sidebar/CCSessionsPanel.css */
.cc-sessions-panel {
  display: flex;
  flex-direction: column;
  padding: 8px;
  gap: 2px;
}

.cc-sessions-empty {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  padding: 12px 8px;
  text-align: center;
}

.cc-sessions-empty code {
  color: var(--accent-primary);
  font-family: inherit;
}

.cc-session-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 4px;
  cursor: pointer;
}

.cc-session-row:hover {
  background: var(--bg-hover);
}

.cc-session-row.dormant {
  opacity: 0.7;
}

.cc-session-indicator {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.cc-session-indicator.active {
  background: var(--accent-primary);
}

.cc-session-indicator.dormant {
  background: transparent;
  border: 1.5px solid var(--text-secondary);
}

.cc-session-name {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cc-session-meta {
  font-size: 11px;
  color: var(--text-secondary);
  flex-shrink: 0;
}

.cc-sessions-project-switch {
  margin-top: 8px;
  padding: 0 8px;
}

.cc-sessions-project-switch select {
  width: 100%;
  padding: 4px 8px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 4px;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}
```

- [ ] **Step 4: Update Sidebar.tsx to include the new panel**

In `src/renderer/components/layout/Sidebar.tsx`, add the import after the existing imports (after line 7):

```typescript
import { CCSessionsPanel } from '../sidebar/CCSessionsPanel'
```

Add to the `panelTitles` record (after line 16):

```typescript
  sessions: 'Claude Code Sessions'
```

Add the panel rendering branch (after the `settings` case, before `null`):

```typescript
        ) : activePanel === 'sessions' ? (
          <CCSessionsPanel />
```

- [ ] **Step 5: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 6: Commit**

```bash
git add src/renderer/components/sidebar/CCSessionsPanel.tsx src/renderer/components/sidebar/CCSessionsPanel.css src/renderer/stores/layout-store.ts src/renderer/components/layout/Sidebar.tsx
git commit -m "feat(worktree): add CC Sessions sidebar panel with project switching"
```

---

## Task 9: Wire Up DockLayout — OSC Events, Modal Triggers, Worktree Terminal Creation

**Files:**
- Modify: `src/renderer/components/dock/DockLayout.tsx`

This is the integration task that connects everything together. The DockLayout needs to:
1. Listen for OSC events (`cctree-request`, `cc-start`, `cc-stop`)
2. Show the session picker modal when `cctree` is triggered
3. Create worktree terminal tabs when a session is created/resumed
4. Show the resolve modal when a worktree terminal tab is closed

- [ ] **Step 1: Add imports for the new components and stores**

At the top of `src/renderer/components/dock/DockLayout.tsx`, add after the existing imports (after line 11):

```typescript
import { useWorktreeStore } from '../../stores/worktree-store'
import { SessionPickerModal } from '../modals/SessionPickerModal'
import { SessionResolveModal } from '../modals/SessionResolveModal'
```

- [ ] **Step 2: Add modal state and worktree store access inside the `DockLayout` component**

Inside the `DockLayout` function, after the existing store hooks (after line 191), add:

```typescript
  const worktreeSessions = useWorktreeStore((s) => s.sessions)
  const addCCSession = useWorktreeStore((s) => s.addCCSession)
  const removeCCSession = useWorktreeStore((s) => s.removeCCSession)
  const refreshWorktrees = useWorktreeStore((s) => s.refresh)

  // Modal state
  const [showSessionPicker, setShowSessionPicker] = useState<{ terminalId: string; pid: string } | null>(null)
  const [showResolveModal, setShowResolveModal] = useState<{ sessionId: string; name: string; branch: string; aheadCount: number } | null>(null)
```

- [ ] **Step 3: Add OSC event listeners**

After the modal state declarations, add a `useEffect` for OSC events:

```typescript
  // Listen for OSC events from container terminals
  useEffect(() => {
    const unsubRequest = window.api.worktree.onSessionRequest((terminalId, pid) => {
      setShowSessionPicker({ terminalId, pid })
    })
    const unsubStart = window.api.worktree.onCCStart((terminalId) => {
      // Determine if this terminal is a worktree session
      const session = worktreeSessions.find(s => s.terminalId === terminalId)
      addCCSession(terminalId, !!session, session?.id || null)
    })
    const unsubStop = window.api.worktree.onCCStop((terminalId) => {
      removeCCSession(terminalId)
      // Check if this was a worktree session and show resolve modal
      const session = worktreeSessions.find(s => s.terminalId === terminalId)
      if (session && containerId && currentProjectPath) {
        window.api.worktree.getAheadCount(containerId, currentProjectPath, session.branch).then(count => {
          setShowResolveModal({
            sessionId: session.id,
            name: session.name,
            branch: session.branch,
            aheadCount: count
          })
        })
      }
    })
    return () => { unsubRequest(); unsubStart(); unsubStop() }
  }, [worktreeSessions, addCCSession, removeCCSession, containerId, currentProjectPath])
```

- [ ] **Step 4: Add session picker handlers**

After the OSC event listeners:

```typescript
  const handleCreateWorktreeSession = useCallback(async (name: string) => {
    if (!containerId || !currentProjectPath) return
    setShowSessionPicker(null)
    const session = await window.api.worktree.create(containerId, currentProjectPath, name)

    // Create a new terminal tab cd'd into the worktree
    const tab = createTerminalTab(currentProjectPath, containerId)
    tab.name = `🌿 ${name}`
    tab.config.worktreeSessionId = session.id
    tab.config.worktreePath = session.worktreePath
    addSession(tab.config.terminalId!, tab.name)

    // Mark session active
    window.api.worktree.setActive(session.id, tab.config.terminalId!)
    await refreshWorktrees(containerId, currentProjectPath)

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
  }, [containerId, currentProjectPath, addSession, refreshWorktrees])

  const handleResumeWorktreeSession = useCallback(async (sessionId: string) => {
    if (!containerId || !currentProjectPath) return
    setShowSessionPicker(null)
    const session = worktreeSessions.find(s => s.id === sessionId)
    if (!session) return

    const tab = createTerminalTab(currentProjectPath, containerId)
    tab.name = `🌿 ${session.name}`
    tab.config.worktreeSessionId = session.id
    tab.config.worktreePath = session.worktreePath
    addSession(tab.config.terminalId!, tab.name)

    window.api.worktree.setActive(session.id, tab.config.terminalId!)
    await refreshWorktrees(containerId, currentProjectPath)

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
  }, [containerId, currentProjectPath, worktreeSessions, addSession, refreshWorktrees])

  const handleResolve = useCallback(async (action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep') => {
    if (!showResolveModal) return
    await window.api.worktree.resolve(showResolveModal.sessionId, action)
    setShowResolveModal(null)
    if (containerId && currentProjectPath) {
      await refreshWorktrees(containerId, currentProjectPath)
    }
  }, [showResolveModal, containerId, currentProjectPath, refreshWorktrees])
```

- [ ] **Step 5: Add modals to the JSX render**

In the DockLayout's return JSX, add the modals right before the closing fragment or wrapper div. Find the end of the component's JSX and add:

```tsx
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
```

- [ ] **Step 6: Update worktree terminal creation to cd into the worktree path**

In the `TerminalComponent` rendering section of DockLayout, the terminal component needs to send a `cd` command when the terminal is a worktree session. This is handled by the existing PtyManager — the terminal tab's `config.worktreePath` will be used.

The TerminalComponent already receives `containerId` from tab config. We need to check if the TerminalComponent sends a post-init command. Look for where the terminal is created and add the worktree cd logic.

Add a new effect after the existing container tab effect that watches for worktree tab creation and sends a `cd` + `cc` command:

```typescript
  // Auto-cd into worktree and launch cc for worktree tabs
  useEffect(() => {
    const panes = allPanes(root)
    for (const pane of panes) {
      for (const tab of pane.tabs) {
        if (tab.config.worktreePath && tab.config.terminalId && !tab.config.worktreeInitDone) {
          tab.config.worktreeInitDone = 'true'
          // Small delay to let terminal initialize
          setTimeout(() => {
            window.api.terminal.write(tab.config.terminalId!, `cd ${tab.config.worktreePath} && cc\n`)
          }, 800)
        }
      }
    }
  }, [root])
```

- [ ] **Step 7: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 8: Commit**

```bash
git add src/renderer/components/dock/DockLayout.tsx
git commit -m "feat(worktree): wire up OSC events, session picker, resolve modal in DockLayout"
```

---

## Task 10: Add Sessions Icon to Activity Bar

**Files:**
- Modify: `src/renderer/components/layout/ActivityBar.tsx` (or wherever the sidebar icons live)

- [ ] **Step 1: Find and read the activity bar component**

Run: `find src/renderer -name "ActivityBar*" -o -name "activity*"` to locate it, then read the file.

The activity bar renders the sidebar panel switcher icons. Add a "sessions" icon for the CC Sessions panel.

- [ ] **Step 2: Add a sessions panel icon**

Add a new icon entry to the activity bar for the `'sessions'` panel. Use a simple terminal/branch icon or the text "CC". Follow the same pattern as the existing icons. Place it after the containers icon.

The icon should call `togglePanel('sessions')` on click, matching the existing pattern.

- [ ] **Step 3: Run `npm run build` to verify**

Run: `npm run build 2>&1 | head -20`
Expected: Build succeeds

- [ ] **Step 4: Commit**

```bash
git add src/renderer/components/layout/ActivityBar.tsx
git commit -m "feat(worktree): add CC Sessions icon to activity bar"
```

---

## Task 11: End-to-End Manual Test

- [ ] **Step 1: Start the dev server**

Run: `npm run dev`

- [ ] **Step 2: Open a project with a running container**

Open a project, start the dev container. Wait for setup to complete.

- [ ] **Step 3: Verify `cctree` alias exists**

In a container terminal, type `alias` and verify that both `cc` and `cctree` are listed with the OSC escape sequences.

- [ ] **Step 4: Test the session picker flow**

Type `cctree` in the terminal. Verify:
- The session picker modal appears
- The name input validates correctly (no spaces, no duplicates)
- Creating a session opens a new terminal tab with "🌿 name"
- The new terminal auto-cds into `/workspaces/.worktrees/<name>` and launches `cc`

- [ ] **Step 5: Test the sidebar panel**

Click the sessions icon in the activity bar. Verify:
- Active CC sessions show with filled orange indicator
- The worktree session shows correctly
- The main checkout CC session shows if `cc` is running in main

- [ ] **Step 6: Test the resolve flow**

Close the worktree terminal tab or exit CC. Verify:
- The resolve modal appears with correct branch and commit count
- "Keep" makes the session dormant in the sidebar
- Resuming via `cctree` shows the dormant session in the picker

- [ ] **Step 7: Test merge/discard**

Create a worktree session, make a change and commit inside it, then close and test:
- "Merge" integrates the changes into the main branch
- "Discard" removes the worktree completely

- [ ] **Step 8: Final commit (if any fixups needed)**

```bash
git add -A
git commit -m "fix(worktree): fixups from end-to-end testing"
```
