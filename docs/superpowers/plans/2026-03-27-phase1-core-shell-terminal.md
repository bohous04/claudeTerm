# Phase 1: Core Shell + Terminal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a working Electron desktop app with a VS Code-like layout, xterm.js terminals, tab management, and flexible split layouts.

**Architecture:** Electron main process manages PTY sessions via node-pty and communicates with the React renderer via IPC. The renderer uses flexlayout-react for dock-style tab/split management, and xterm.js for terminal rendering. Zustand manages app state.

**Tech Stack:** Electron 35, electron-vite, React 18, TypeScript, xterm.js v5, node-pty, flexlayout-react, Zustand

---

## File Structure

```
src/
├── main/
│   ├── index.ts              # Electron app entry, window creation, lifecycle
│   ├── pty-manager.ts         # PTY session lifecycle (create, write, resize, destroy)
│   └── ipc-handlers.ts        # IPC bridge between main ↔ renderer
├── preload/
│   ├── index.ts               # contextBridge exposing terminal + window APIs
│   └── types.ts               # Shared type definitions for IPC API
└── renderer/
    ├── index.html             # HTML entry point
    ├── main.tsx               # React entry point
    ├── App.tsx                # Root layout component
    ├── App.css                # Root layout styles
    ├── global.css             # CSS variables, reset, fonts
    ├── components/
    │   ├── layout/
    │   │   ├── ActivityBar.tsx    # Icon strip (left edge)
    │   │   ├── ActivityBar.css
    │   │   ├── Sidebar.tsx        # Context-dependent side panel
    │   │   ├── Sidebar.css
    │   │   ├── StatusBar.tsx      # Bottom status bar
    │   │   ├── StatusBar.css
    │   │   ├── TitleBar.tsx       # Custom title bar
    │   │   └── TitleBar.css
    │   └── terminal/
    │       ├── TerminalComponent.tsx  # xterm.js wrapper
    │       └── TerminalComponent.css
    └── stores/
        ├── layout-store.ts       # Sidebar state, active panel
        └── terminal-store.ts     # Terminal session metadata
```

---

### Task 1: Project Scaffold

**Files:**
- Create: `package.json`
- Create: `electron.vite.config.ts`
- Create: `tsconfig.json`
- Create: `tsconfig.node.json`
- Create: `tsconfig.web.json`
- Create: `src/main/index.ts` (placeholder)
- Create: `src/preload/index.ts` (placeholder)
- Create: `src/renderer/index.html`
- Create: `src/renderer/main.tsx` (placeholder)
- Create: `.gitignore`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "claudeterm",
  "version": "0.1.0",
  "description": "Terminal app for running Claude Code in dev containers",
  "main": "./out/main/index.js",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "preview": "electron-vite preview",
    "postinstall": "electron-rebuild -f -w node-pty"
  },
  "dependencies": {
    "node-pty": "^1.0.0",
    "@xterm/xterm": "^5.5.0",
    "@xterm/addon-fit": "^0.10.0",
    "@xterm/addon-webgl": "^0.18.0",
    "flexlayout-react": "^0.8.1",
    "zustand": "^5.0.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "electron": "^35.0.0",
    "electron-vite": "^2.3.0",
    "electron-rebuild": "^3.2.9",
    "@vitejs/plugin-react": "^4.3.0",
    "typescript": "^5.5.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@types/node": "^20.14.0"
  }
}
```

- [ ] **Step 2: Create electron.vite.config.ts**

```ts
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    plugins: [react()]
  }
})
```

- [ ] **Step 3: Create tsconfig.json**

```json
{
  "files": [],
  "references": [
    { "path": "./tsconfig.node.json" },
    { "path": "./tsconfig.web.json" }
  ]
}
```

- [ ] **Step 4: Create tsconfig.node.json**

```json
{
  "compilerOptions": {
    "composite": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "target": "ESNext",
    "lib": ["ESNext"],
    "outDir": "./out",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": ["node"]
  },
  "include": ["src/main/**/*", "src/preload/**/*", "electron.vite.config.ts"]
}
```

- [ ] **Step 5: Create tsconfig.web.json**

```json
{
  "compilerOptions": {
    "composite": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "target": "ESNext",
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "outDir": "./out",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "jsx": "react-jsx",
    "resolveJsonModule": true
  },
  "include": ["src/renderer/**/*"]
}
```

- [ ] **Step 6: Create placeholder entry files**

`src/main/index.ts`:
```ts
// Placeholder — implemented in Task 2
```

`src/preload/index.ts`:
```ts
// Placeholder — implemented in Task 3
```

`src/renderer/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ClaudeTerm</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

`src/renderer/main.tsx`:
```tsx
import React from 'react'
import ReactDOM from 'react-dom/client'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <div>ClaudeTerm loading...</div>
  </React.StrictMode>
)
```

- [ ] **Step 7: Create .gitignore**

```
node_modules/
out/
dist/
.superpowers/
*.log
```

- [ ] **Step 8: Install dependencies and verify build**

Run: `npm install`
Run: `npm run dev`
Expected: Electron window opens showing "ClaudeTerm loading..."

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: scaffold Electron + React project with electron-vite"
```

---

### Task 2: Electron Main Process + Window

**Files:**
- Modify: `src/main/index.ts`

- [ ] **Step 1: Implement main process**

`src/main/index.ts`:
```ts
import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 12, y: 12 },
    backgroundColor: '#0d0d1a',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
```

Note: This uses `@electron-toolkit/utils` for `is.dev`. Add it to dependencies:
```bash
npm install @electron-toolkit/utils
```

- [ ] **Step 2: Verify window opens with custom title bar**

Run: `npm run dev`
Expected: Electron window opens with dark background, hidden title bar on macOS, traffic lights positioned correctly.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: implement Electron main process with custom window"
```

---

### Task 3: Preload Script + IPC Types

**Files:**
- Create: `src/preload/types.ts`
- Modify: `src/preload/index.ts`

- [ ] **Step 1: Define IPC API types**

`src/preload/types.ts`:
```ts
export interface TerminalAPI {
  create: (id: string, cols: number, rows: number, cwd?: string) => Promise<void>
  write: (id: string, data: string) => void
  resize: (id: string, cols: number, rows: number) => void
  destroy: (id: string) => Promise<void>
  onData: (callback: (id: string, data: string) => void) => void
  onExit: (callback: (id: string, exitCode: number) => void) => void
}

export interface WindowAPI {
  platform: string
  minimize: () => void
  maximize: () => void
  close: () => void
  isMaximized: () => Promise<boolean>
  onMaximizeChange: (callback: (maximized: boolean) => void) => void
}

export interface ElectronAPI {
  terminal: TerminalAPI
  window: WindowAPI
}

declare global {
  interface Window {
    api: ElectronAPI
  }
}
```

- [ ] **Step 2: Implement preload script**

`src/preload/index.ts`:
```ts
import { contextBridge, ipcRenderer } from 'electron'
import type { ElectronAPI } from './types'

const api: ElectronAPI = {
  terminal: {
    create: (id, cols, rows, cwd) =>
      ipcRenderer.invoke('terminal:create', id, cols, rows, cwd),
    write: (id, data) =>
      ipcRenderer.send('terminal:write', id, data),
    resize: (id, cols, rows) =>
      ipcRenderer.send('terminal:resize', id, cols, rows),
    destroy: (id) =>
      ipcRenderer.invoke('terminal:destroy', id),
    onData: (callback) => {
      ipcRenderer.on('terminal:data', (_, id, data) => callback(id, data))
    },
    onExit: (callback) => {
      ipcRenderer.on('terminal:exit', (_, id, exitCode) => callback(id, exitCode))
    }
  },
  window: {
    platform: process.platform,
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximizeChange: (callback) => {
      ipcRenderer.on('window:maximizeChange', (_, maximized) => callback(maximized))
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: add preload script with terminal and window IPC APIs"
```

---

### Task 4: PTY Manager + IPC Handlers

**Files:**
- Create: `src/main/pty-manager.ts`
- Create: `src/main/ipc-handlers.ts`
- Modify: `src/main/index.ts` (register handlers)

- [ ] **Step 1: Implement PTY Manager**

`src/main/pty-manager.ts`:
```ts
import { spawn, IPty } from 'node-pty'
import os from 'os'

interface PtySession {
  pty: IPty
  onDataDisposable: { dispose: () => void }
}

export class PtyManager {
  private sessions: Map<string, PtySession> = new Map()

  getDefaultShell(): string {
    if (os.platform() === 'win32') {
      return 'powershell.exe'
    }
    return process.env.SHELL || '/bin/zsh'
  }

  create(
    id: string,
    cols: number,
    rows: number,
    cwd?: string,
    onData?: (data: string) => void,
    onExit?: (exitCode: number) => void
  ): void {
    if (this.sessions.has(id)) {
      this.destroy(id)
    }

    const shell = this.getDefaultShell()
    const pty = spawn(shell, [], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: cwd || os.homedir(),
      env: process.env as Record<string, string>
    })

    const onDataDisposable = pty.onData((data) => {
      onData?.(data)
    })

    pty.onExit(({ exitCode }) => {
      onExit?.(exitCode)
      this.sessions.delete(id)
    })

    this.sessions.set(id, { pty, onDataDisposable })
  }

  write(id: string, data: string): void {
    this.sessions.get(id)?.pty.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    try {
      this.sessions.get(id)?.pty.resize(cols, rows)
    } catch {
      // Ignore resize errors (terminal might be closing)
    }
  }

  destroy(id: string): void {
    const session = this.sessions.get(id)
    if (session) {
      session.onDataDisposable.dispose()
      session.pty.kill()
      this.sessions.delete(id)
    }
  }

  destroyAll(): void {
    for (const id of this.sessions.keys()) {
      this.destroy(id)
    }
  }
}
```

- [ ] **Step 2: Implement IPC handlers**

`src/main/ipc-handlers.ts`:
```ts
import { ipcMain, BrowserWindow } from 'electron'
import { PtyManager } from './pty-manager'

const ptyManager = new PtyManager()

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  // Terminal handlers
  ipcMain.handle('terminal:create', (_, id: string, cols: number, rows: number, cwd?: string) => {
    ptyManager.create(
      id,
      cols,
      rows,
      cwd,
      (data) => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal:data', id, data)
        }
      },
      (exitCode) => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal:exit', id, exitCode)
        }
      }
    )
  })

  ipcMain.on('terminal:write', (_, id: string, data: string) => {
    ptyManager.write(id, data)
  })

  ipcMain.on('terminal:resize', (_, id: string, cols: number, rows: number) => {
    ptyManager.resize(id, cols, rows)
  })

  ipcMain.handle('terminal:destroy', (_, id: string) => {
    ptyManager.destroy(id)
  })

  // Window handlers
  ipcMain.on('window:minimize', () => {
    mainWindow.minimize()
  })

  ipcMain.on('window:maximize', () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize()
    } else {
      mainWindow.maximize()
    }
  })

  ipcMain.on('window:close', () => {
    mainWindow.close()
  })

  ipcMain.handle('window:isMaximized', () => {
    return mainWindow.isMaximized()
  })

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximizeChange', true)
  })

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximizeChange', false)
  })

  // Cleanup on window close
  mainWindow.on('closed', () => {
    ptyManager.destroyAll()
  })
}

export { ptyManager }
```

- [ ] **Step 3: Register handlers in main process**

Update `src/main/index.ts` — add after `createWindow()`:

```ts
import { registerIpcHandlers } from './ipc-handlers'

// Inside app.whenReady().then():
app.whenReady().then(() => {
  createWindow()
  registerIpcHandlers(mainWindow!)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
      registerIpcHandlers(mainWindow!)
    }
  })
})
```

- [ ] **Step 4: Verify app still launches**

Run: `npm run dev`
Expected: App opens without errors. No visible change yet (terminal UI not connected).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add PTY manager and IPC handlers for terminal sessions"
```

---

### Task 5: Global Styles + CSS Variables

**Files:**
- Create: `src/renderer/global.css`

- [ ] **Step 1: Create global styles with theme variables**

`src/renderer/global.css`:
```css
:root {
  /* Background colors */
  --bg-primary: #0d0d1a;
  --bg-secondary: #16162a;
  --bg-tertiary: #1a1a2e;
  --bg-elevated: #1e1e36;
  --bg-hover: rgba(255, 255, 255, 0.05);
  --bg-active: rgba(124, 138, 255, 0.1);

  /* Text colors */
  --text-primary: #e0e0e0;
  --text-secondary: #a0a0b0;
  --text-muted: #606070;
  --text-accent: #7c8aff;

  /* Accent colors */
  --accent-primary: #7c8aff;
  --accent-green: #50c878;
  --accent-orange: #f0a050;
  --accent-red: #ff6b9d;
  --accent-purple: #c084fc;

  /* Border */
  --border-color: rgba(255, 255, 255, 0.08);
  --border-active: rgba(124, 138, 255, 0.5);

  /* Status bar */
  --statusbar-bg: #7c8aff;
  --statusbar-text: #0d0d1a;

  /* Sizing */
  --activity-bar-width: 44px;
  --sidebar-width: 240px;
  --titlebar-height: 38px;
  --statusbar-height: 24px;
  --tabbar-height: 36px;

  /* Font */
  --font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  --font-mono: 'Menlo', 'Monaco', 'Courier New', monospace;
  --font-size-sm: 11px;
  --font-size-base: 13px;
}

* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body, #root {
  height: 100%;
  width: 100%;
  overflow: hidden;
  font-family: var(--font-sans);
  font-size: var(--font-size-base);
  color: var(--text-primary);
  background: var(--bg-primary);
  -webkit-font-smoothing: antialiased;
  user-select: none;
}

::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: transparent;
}

::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 4px;
}

::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.2);
}
```

- [ ] **Step 2: Import global styles in main.tsx**

Update `src/renderer/main.tsx`:
```tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import './global.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <div>ClaudeTerm loading...</div>
  </React.StrictMode>
)
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: add global styles with dark theme CSS variables"
```

---

### Task 6: Layout Shell Components

**Files:**
- Create: `src/renderer/components/layout/TitleBar.tsx`
- Create: `src/renderer/components/layout/TitleBar.css`
- Create: `src/renderer/components/layout/ActivityBar.tsx`
- Create: `src/renderer/components/layout/ActivityBar.css`
- Create: `src/renderer/components/layout/Sidebar.tsx`
- Create: `src/renderer/components/layout/Sidebar.css`
- Create: `src/renderer/components/layout/StatusBar.tsx`
- Create: `src/renderer/components/layout/StatusBar.css`
- Create: `src/renderer/stores/layout-store.ts`
- Create: `src/renderer/App.tsx`
- Create: `src/renderer/App.css`
- Modify: `src/renderer/main.tsx`

- [ ] **Step 1: Create layout store**

`src/renderer/stores/layout-store.ts`:
```ts
import { create } from 'zustand'

export type SidebarPanel = 'repos' | 'files' | 'git' | 'skills' | 'settings'

interface LayoutState {
  activePanel: SidebarPanel
  sidebarVisible: boolean
  sidebarWidth: number
  setActivePanel: (panel: SidebarPanel) => void
  toggleSidebar: () => void
  togglePanel: (panel: SidebarPanel) => void
  setSidebarWidth: (width: number) => void
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  activePanel: 'repos',
  sidebarVisible: true,
  sidebarWidth: 240,

  setActivePanel: (panel) => set({ activePanel: panel, sidebarVisible: true }),

  toggleSidebar: () => set((s) => ({ sidebarVisible: !s.sidebarVisible })),

  togglePanel: (panel) => {
    const { activePanel, sidebarVisible } = get()
    if (activePanel === panel && sidebarVisible) {
      set({ sidebarVisible: false })
    } else {
      set({ activePanel: panel, sidebarVisible: true })
    }
  },

  setSidebarWidth: (width) => set({ sidebarWidth: Math.max(160, Math.min(500, width)) })
}))
```

- [ ] **Step 2: Create TitleBar component**

`src/renderer/components/layout/TitleBar.tsx`:
```tsx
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
      {/* Draggable region */}
      <div className="titlebar-drag">
        <span className="titlebar-title">ClaudeTerm</span>
      </div>

      {/* Windows controls (hidden on macOS — uses native traffic lights) */}
      {platform === 'win32' && (
        <div className="titlebar-controls">
          <button className="titlebar-btn" onClick={() => window.api.window.minimize()}>
            &#x2014;
          </button>
          <button className="titlebar-btn" onClick={() => window.api.window.maximize()}>
            {maximized ? '❐' : '□'}
          </button>
          <button className="titlebar-btn titlebar-btn-close" onClick={() => window.api.window.close()}>
            ✕
          </button>
        </div>
      )}
    </div>
  )
}
```

`src/renderer/components/layout/TitleBar.css`:
```css
.titlebar {
  height: var(--titlebar-height);
  background: var(--bg-tertiary);
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.titlebar[data-platform="darwin"] {
  padding-left: 80px; /* Space for traffic lights */
}

.titlebar-drag {
  flex: 1;
  -webkit-app-region: drag;
  height: 100%;
  display: flex;
  align-items: center;
  padding: 0 12px;
}

.titlebar-title {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  font-weight: 500;
}

.titlebar-controls {
  display: flex;
  height: 100%;
  -webkit-app-region: no-drag;
}

.titlebar-btn {
  width: 46px;
  height: 100%;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.titlebar-btn:hover {
  background: var(--bg-hover);
}

.titlebar-btn-close:hover {
  background: #e81123;
  color: white;
}
```

- [ ] **Step 3: Create ActivityBar component**

`src/renderer/components/layout/ActivityBar.tsx`:
```tsx
import { useLayoutStore, SidebarPanel } from '../../stores/layout-store'
import './ActivityBar.css'

interface ActivityItem {
  id: SidebarPanel
  icon: string
  label: string
  position?: 'bottom'
}

const items: ActivityItem[] = [
  { id: 'repos', icon: '📦', label: 'Repositories' },
  { id: 'files', icon: '📁', label: 'File Explorer' },
  { id: 'git', icon: '🔀', label: 'Git Changes' },
  { id: 'skills', icon: '🧩', label: 'Skills & MCPs' },
  { id: 'settings', icon: '⚙️', label: 'Settings', position: 'bottom' }
]

export function ActivityBar() {
  const { activePanel, sidebarVisible, togglePanel } = useLayoutStore()

  const topItems = items.filter((i) => i.position !== 'bottom')
  const bottomItems = items.filter((i) => i.position === 'bottom')

  const renderItem = (item: ActivityItem) => (
    <button
      key={item.id}
      className={`activity-item ${activePanel === item.id && sidebarVisible ? 'active' : ''}`}
      onClick={() => togglePanel(item.id)}
      title={item.label}
    >
      <span className="activity-icon">{item.icon}</span>
    </button>
  )

  return (
    <div className="activity-bar">
      <div className="activity-top">{topItems.map(renderItem)}</div>
      <div className="activity-bottom">{bottomItems.map(renderItem)}</div>
    </div>
  )
}
```

`src/renderer/components/layout/ActivityBar.css`:
```css
.activity-bar {
  width: var(--activity-bar-width);
  background: var(--bg-secondary);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}

.activity-top {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 4px;
}

.activity-bottom {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 4px;
}

.activity-item {
  width: 100%;
  height: 40px;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  border-left: 2px solid transparent;
  transition: background 0.1s;
}

.activity-item:hover {
  background: var(--bg-hover);
}

.activity-item.active {
  border-left-color: var(--accent-primary);
  background: var(--bg-active);
}

.activity-icon {
  font-size: 18px;
  line-height: 1;
}
```

- [ ] **Step 4: Create Sidebar component**

`src/renderer/components/layout/Sidebar.tsx`:
```tsx
import { useLayoutStore } from '../../stores/layout-store'
import './Sidebar.css'

const panelTitles: Record<string, string> = {
  repos: 'Repositories',
  files: 'Explorer',
  git: 'Source Control',
  skills: 'Skills & MCPs',
  settings: 'Settings'
}

export function Sidebar() {
  const { activePanel, sidebarVisible, sidebarWidth } = useLayoutStore()

  if (!sidebarVisible) return null

  return (
    <div className="sidebar" style={{ width: sidebarWidth }}>
      <div className="sidebar-header">
        <span className="sidebar-title">{panelTitles[activePanel]}</span>
      </div>
      <div className="sidebar-content">
        <div className="sidebar-placeholder">
          {activePanel === 'repos' && <ReposPlaceholder />}
          {activePanel === 'files' && <span className="sidebar-empty">Open a project to see files</span>}
          {activePanel === 'git' && <span className="sidebar-empty">Open a project to see changes</span>}
          {activePanel === 'skills' && <span className="sidebar-empty">Skills & MCP sync</span>}
          {activePanel === 'settings' && <span className="sidebar-empty">Settings dashboard</span>}
        </div>
      </div>
    </div>
  )
}

function ReposPlaceholder() {
  return (
    <div className="repos-placeholder">
      <div className="sidebar-empty">No repositories configured</div>
      <button className="sidebar-action-btn">+ Add Repository</button>
    </div>
  )
}
```

`src/renderer/components/layout/Sidebar.css`:
```css
.sidebar {
  background: var(--bg-tertiary);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  overflow: hidden;
}

.sidebar-header {
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
}

.sidebar-title {
  font-size: var(--font-size-sm);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-secondary);
  font-weight: 600;
}

.sidebar-content {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
}

.sidebar-placeholder {
  padding: 0 14px;
}

.sidebar-empty {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
  text-align: center;
  padding: 24px 0;
}

.repos-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.sidebar-action-btn {
  padding: 6px 16px;
  background: var(--bg-active);
  color: var(--accent-primary);
  border: 1px solid var(--border-active);
  border-radius: 4px;
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.sidebar-action-btn:hover {
  background: rgba(124, 138, 255, 0.2);
}
```

- [ ] **Step 5: Create StatusBar component**

`src/renderer/components/layout/StatusBar.tsx`:
```tsx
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
```

`src/renderer/components/layout/StatusBar.css`:
```css
.statusbar {
  height: var(--statusbar-height);
  background: var(--statusbar-bg);
  color: var(--statusbar-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  font-size: 11px;
  flex-shrink: 0;
}

.statusbar-left,
.statusbar-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.statusbar-item {
  display: flex;
  align-items: center;
  gap: 4px;
}
```

- [ ] **Step 6: Create App component and wire layout**

`src/renderer/App.css`:
```css
.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  overflow: hidden;
}

.app-body {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.main-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-primary);
}

.main-content-area {
  flex: 1;
  overflow: hidden;
  position: relative;
}
```

`src/renderer/App.tsx`:
```tsx
import { TitleBar } from './components/layout/TitleBar'
import { ActivityBar } from './components/layout/ActivityBar'
import { Sidebar } from './components/layout/Sidebar'
import { StatusBar } from './components/layout/StatusBar'
import './App.css'

export function App() {
  return (
    <div className="app">
      <TitleBar />
      <div className="app-body">
        <ActivityBar />
        <Sidebar />
        <div className="main-content">
          <div className="main-content-area">
            {/* FlexLayout will go here in Task 8 */}
            <div style={{ padding: 24, color: 'var(--text-muted)' }}>
              Terminal area — coming next...
            </div>
          </div>
        </div>
      </div>
      <StatusBar />
    </div>
  )
}
```

Update `src/renderer/main.tsx`:
```tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import './global.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
```

- [ ] **Step 7: Verify layout renders correctly**

Run: `npm run dev`
Expected: Dark window with title bar, activity bar on left with icons, sidebar showing "Repositories", empty main content area, and blue status bar at bottom. Clicking activity bar icons switches the sidebar panel title.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: add VS Code-like layout shell with activity bar, sidebar, and status bar"
```

---

### Task 7: Terminal Component

**Files:**
- Create: `src/renderer/components/terminal/TerminalComponent.tsx`
- Create: `src/renderer/components/terminal/TerminalComponent.css`
- Create: `src/renderer/stores/terminal-store.ts`

- [ ] **Step 1: Create terminal store**

`src/renderer/stores/terminal-store.ts`:
```ts
import { create } from 'zustand'

export interface TerminalSession {
  id: string
  title: string
  isActive: boolean
}

interface TerminalState {
  sessions: TerminalSession[]
  addSession: (id: string, title: string) => void
  removeSession: (id: string) => void
  updateTitle: (id: string, title: string) => void
}

export const useTerminalStore = create<TerminalState>((set) => ({
  sessions: [],

  addSession: (id, title) =>
    set((s) => ({
      sessions: [...s.sessions, { id, title, isActive: true }]
    })),

  removeSession: (id) =>
    set((s) => ({
      sessions: s.sessions.filter((t) => t.id !== id)
    })),

  updateTitle: (id, title) =>
    set((s) => ({
      sessions: s.sessions.map((t) => (t.id === id ? { ...t, title } : t))
    }))
}))
```

- [ ] **Step 2: Create Terminal component**

`src/renderer/components/terminal/TerminalComponent.css`:
```css
.terminal-container {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg-primary);
}

.terminal-container .xterm {
  padding: 4px 8px;
  height: 100%;
}

.terminal-container .xterm-viewport {
  overflow-y: auto !important;
}
```

`src/renderer/components/terminal/TerminalComponent.tsx`:
```tsx
import { useEffect, useRef, useCallback } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import './TerminalComponent.css'

interface TerminalComponentProps {
  id: string
  isVisible: boolean
}

export function TerminalComponent({ id, isVisible }: TerminalComponentProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const initializedRef = useRef(false)

  const handleData = useCallback(
    (termId: string, data: string) => {
      if (termId === id && terminalRef.current) {
        terminalRef.current.write(data)
      }
    },
    [id]
  )

  useEffect(() => {
    if (!containerRef.current || initializedRef.current) return
    initializedRef.current = true

    const terminal = new Terminal({
      theme: {
        background: '#0d0d1a',
        foreground: '#e0e0e0',
        cursor: '#7c8aff',
        cursorAccent: '#0d0d1a',
        selectionBackground: 'rgba(124, 138, 255, 0.3)',
        black: '#1a1a2e',
        red: '#ff6b9d',
        green: '#50c878',
        yellow: '#f0a050',
        blue: '#7c8aff',
        magenta: '#c084fc',
        cyan: '#4ecdc4',
        white: '#e0e0e0',
        brightBlack: '#606070',
        brightRed: '#ff8fab',
        brightGreen: '#6ee7a0',
        brightYellow: '#f5c06e',
        brightBlue: '#99a5ff',
        brightMagenta: '#d4a5ff',
        brightCyan: '#7eddd6',
        brightWhite: '#ffffff'
      },
      fontFamily: "'Menlo', 'Monaco', 'Courier New', monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 10000,
      allowProposedApi: true
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(containerRef.current)

    try {
      const webglAddon = new WebglAddon()
      webglAddon.onContextLoss(() => {
        webglAddon.dispose()
      })
      terminal.loadAddon(webglAddon)
    } catch {
      // WebGL not available, fall back to canvas renderer
    }

    fitAddon.fit()

    const { cols, rows } = terminal
    window.api.terminal.create(id, cols, rows)

    terminal.onData((data) => {
      window.api.terminal.write(id, data)
    })

    terminal.onResize(({ cols, rows }) => {
      window.api.terminal.resize(id, cols, rows)
    })

    window.api.terminal.onData(handleData)

    const resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        fitAddon.fit()
      })
    })
    resizeObserver.observe(containerRef.current)

    terminalRef.current = terminal
    fitAddonRef.current = fitAddon

    return () => {
      resizeObserver.disconnect()
      window.api.terminal.destroy(id)
      terminal.dispose()
    }
  }, [id, handleData])

  useEffect(() => {
    if (isVisible && terminalRef.current) {
      requestAnimationFrame(() => {
        fitAddonRef.current?.fit()
        terminalRef.current?.focus()
      })
    }
  }, [isVisible])

  return <div ref={containerRef} className="terminal-container" />
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: add xterm.js terminal component with PTY integration"
```

---

### Task 8: FlexLayout Tab/Split System

**Files:**
- Create: `src/renderer/components/dock/DockLayout.tsx`
- Create: `src/renderer/components/dock/DockLayout.css`
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Create DockLayout component**

`src/renderer/components/dock/DockLayout.css`:
```css
.dock-layout {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

/* FlexLayout theme overrides for dark theme */
.flexlayout__layout {
  --color-text: var(--text-primary);
  --color-background: var(--bg-primary);
  --color-base: var(--bg-primary);
  --color-1: var(--bg-secondary);
  --color-2: var(--bg-tertiary);
  --color-3: var(--border-color);
  --color-4: var(--bg-hover);
  --color-5: var(--accent-primary);
  --color-6: var(--text-secondary);
  --color-drag1: rgba(124, 138, 255, 0.2);
  --color-drag2: rgba(124, 138, 255, 0.4);
  --font-size: 11px;
  --font-family: var(--font-sans);
}

.flexlayout__tab {
  background: var(--bg-primary) !important;
  overflow: hidden;
}

.flexlayout__tabset {
  background: var(--bg-secondary) !important;
  border-bottom: 1px solid var(--border-color);
}

.flexlayout__tabset_header {
  background: var(--bg-secondary) !important;
}

.flexlayout__tab_button {
  background: transparent !important;
  color: var(--text-muted) !important;
  padding: 4px 12px !important;
  font-size: 11px !important;
  border-right: 1px solid var(--border-color) !important;
}

.flexlayout__tab_button--selected {
  background: var(--bg-primary) !important;
  color: var(--text-primary) !important;
}

.flexlayout__tab_button:hover {
  background: var(--bg-hover) !important;
}

.flexlayout__tab_button_trailing {
  display: flex;
  align-items: center;
  margin-left: 6px;
  width: 16px;
  height: 16px;
  border-radius: 3px;
  justify-content: center;
}

.flexlayout__tab_button_trailing:hover {
  background: rgba(255, 255, 255, 0.1);
}

.flexlayout__tab_toolbar_button {
  color: var(--text-muted) !important;
  font-size: 16px;
  cursor: pointer;
  padding: 2px 6px;
}

.flexlayout__tab_toolbar_button:hover {
  color: var(--text-primary) !important;
}

.flexlayout__splitter {
  background: var(--border-color) !important;
}

.flexlayout__splitter:hover {
  background: var(--accent-primary) !important;
}

.flexlayout__splitter_drag {
  background: var(--accent-primary) !important;
}

.flexlayout__border_button {
  background: var(--bg-secondary) !important;
  color: var(--text-secondary) !important;
}
```

`src/renderer/components/dock/DockLayout.tsx`:
```tsx
import { useCallback, useRef } from 'react'
import {
  Layout,
  Model,
  TabNode,
  Action,
  Actions,
  IJsonModel,
  ITabSetRenderValues
} from 'flexlayout-react'
import 'flexlayout-react/style/dark.css'
import { TerminalComponent } from '../terminal/TerminalComponent'
import { useTerminalStore } from '../../stores/terminal-store'
import './DockLayout.css'

let terminalCounter = 0

function generateTerminalId(): string {
  terminalCounter += 1
  return `term-${terminalCounter}`
}

const defaultLayout: IJsonModel = {
  global: {
    tabEnableClose: true,
    tabSetEnableMaximize: true,
    tabSetMinWidth: 100,
    tabSetMinHeight: 100,
    splitterSize: 4,
    tabSetHeaderHeight: 0,
    tabSetTabStripHeight: 36
  },
  borders: [],
  layout: {
    type: 'row',
    weight: 100,
    children: [
      {
        type: 'tabset',
        weight: 100,
        children: [
          {
            type: 'tab',
            name: 'Terminal 1',
            component: 'terminal',
            config: { terminalId: 'term-1' }
          }
        ]
      }
    ]
  }
}

export function DockLayout() {
  const modelRef = useRef(Model.fromJson(defaultLayout))
  const addSession = useTerminalStore((s) => s.addSession)
  const removeSession = useTerminalStore((s) => s.removeSession)

  // Track initial terminal
  const initializedRef = useRef(false)
  if (!initializedRef.current) {
    initializedRef.current = true
    terminalCounter = 1
    addSession('term-1', 'Terminal 1')
  }

  const factory = useCallback((node: TabNode) => {
    const component = node.getComponent()
    const config = node.getConfig()

    if (component === 'terminal') {
      return (
        <TerminalComponent
          id={config.terminalId}
          isVisible={node.isVisible()}
        />
      )
    }

    return <div>Unknown component: {component}</div>
  }, [])

  const handleAction = useCallback(
    (action: Action) => {
      if (action.type === Actions.DELETE_TAB) {
        const node = modelRef.current.getNodeById(action.data.node)
        if (node instanceof TabNode) {
          const config = node.getConfig()
          if (config?.terminalId) {
            removeSession(config.terminalId)
          }
        }
      }
      return action
    },
    [removeSession]
  )

  const handleAddTerminal = useCallback(() => {
    const id = generateTerminalId()
    const name = `Terminal ${terminalCounter}`
    addSession(id, name)

    modelRef.current.doAction(
      Actions.addNode(
        {
          type: 'tab',
          name,
          component: 'terminal',
          config: { terminalId: id }
        },
        modelRef.current.getRoot().getChildren()[0].getId(),
        0,
        -1
      )
    )
  }, [addSession])

  const onRenderTabSet = useCallback(
    (node: TabNode | { getId: () => string }, renderValues: ITabSetRenderValues) => {
      renderValues.stickyButtons.push(
        <button
          key="add"
          className="flexlayout__tab_toolbar_button"
          title="New terminal"
          onClick={handleAddTerminal}
        >
          +
        </button>
      )
    },
    [handleAddTerminal]
  )

  return (
    <div className="dock-layout">
      <Layout
        model={modelRef.current}
        factory={factory}
        onAction={handleAction}
        onRenderTabSet={onRenderTabSet}
        realtimeResize
      />
    </div>
  )
}
```

- [ ] **Step 2: Wire DockLayout into App**

Update `src/renderer/App.tsx`:
```tsx
import { TitleBar } from './components/layout/TitleBar'
import { ActivityBar } from './components/layout/ActivityBar'
import { Sidebar } from './components/layout/Sidebar'
import { StatusBar } from './components/layout/StatusBar'
import { DockLayout } from './components/dock/DockLayout'
import './App.css'

export function App() {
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
    </div>
  )
}
```

- [ ] **Step 3: Verify terminals work with tabs and splits**

Run: `npm run dev`
Expected:
1. App opens with one terminal tab running a shell
2. You can type commands and see output
3. Click "+" button to add new terminal tabs
4. Drag a tab to the edge of the content area to split (side-by-side, stacked)
5. Close tabs with the X button
6. Resize split panes by dragging the divider

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: add flexlayout dock system with tab management and terminal splits"
```

---

### Task 9: Windows Clipboard Handler

**Files:**
- Modify: `src/renderer/components/terminal/TerminalComponent.tsx`
- Modify: `src/preload/index.ts`
- Modify: `src/preload/types.ts`

- [ ] **Step 1: Add clipboard API to preload**

Add to `src/preload/types.ts`:
```ts
export interface ClipboardAPI {
  readText: () => Promise<string>
  readImage: () => Promise<string | null>  // base64 PNG or null
}

// Add to ElectronAPI:
export interface ElectronAPI {
  terminal: TerminalAPI
  window: WindowAPI
  clipboard: ClipboardAPI
}
```

Add to `src/preload/index.ts`:
```ts
import { contextBridge, ipcRenderer, clipboard, nativeImage } from 'electron'

// Add clipboard to the api object:
clipboard: {
  readText: async () => clipboard.readText(),
  readImage: async () => {
    const image = clipboard.readImage()
    if (image.isEmpty()) return null
    return image.toDataURL()
  }
}
```

- [ ] **Step 2: Add paste handler to Terminal component**

Add to `TerminalComponent.tsx`, inside the `useEffect` that creates the terminal, after `terminal.open(containerRef.current)`:

```tsx
// Windows clipboard fix — intercept Ctrl+V
if (window.api.window.platform === 'win32') {
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type === 'keydown' && event.ctrlKey && event.key === 'v') {
      event.preventDefault()
      window.api.clipboard.readText().then((text) => {
        if (text) {
          window.api.terminal.write(id, text)
        }
      })
      return false
    }
    return true
  })
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: add Windows clipboard paste fix for terminals"
```

---

### Task 10: Polish + Integration Verification

**Files:**
- Modify: various files for fixes

- [ ] **Step 1: Fix any TypeScript errors**

Run: `npx tsc --noEmit`
Fix all reported errors.

- [ ] **Step 2: Verify full workflow on macOS**

Run: `npm run dev`

Test checklist:
1. Window opens with correct dark theme
2. Activity bar icons are clickable, sidebar switches panels
3. Terminal is interactive — can run `ls`, `echo hello`, etc.
4. Can add new terminals via "+" button
5. Can close terminals via tab X button
6. Can drag tabs to create splits (side-by-side, stacked, etc.)
7. Can resize splits by dragging dividers
8. Terminal auto-resizes when window resizes
9. Status bar shows at bottom

- [ ] **Step 3: Fix any issues found during testing**

Address any bugs found in Step 2.

- [ ] **Step 4: Commit final polish**

```bash
git add -A
git commit -m "fix: polish and integration fixes for Phase 1"
```

- [ ] **Step 5: Push to remote**

```bash
git push origin main
```
