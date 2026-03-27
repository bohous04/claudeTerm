# ClaudeTerm — Design Spec

A cross-platform desktop app (macOS primary, Windows secondary — 65/35 split) built to run Claude Code in isolated dev containers, manage repositories, and sync skills/MCPs across machines.

## Tech Stack

- **Framework:** Electron (minimal) + React
- **Terminal:** xterm.js with node-pty
- **Code/Markdown editor:** Monaco editor
- **Dev containers:** `@devcontainers/cli` (same engine as VS Code)
- **Build tooling:** Vite (for renderer process)
- **State management:** TBD during implementation — lean toward Zustand or similar lightweight solution

## Architecture

### Main Process (Node.js)

Handles all system-level operations:

- **PTY Manager** — spawns shell sessions (zsh on macOS, PowerShell on Windows), manages terminal I/O via node-pty, bridges to xterm.js in the renderer
- **Container Manager** — wraps `@devcontainers/cli` for building, starting, stopping, rebuilding, and removing dev containers. Handles auto-generation of `devcontainer.json` for repos that lack one (language detection via package.json, requirements.txt, go.mod, etc.)
- **Git Service** — local git operations: status, diff, log, stage, commit. Powers the git changes panel in the UI
- **GitHub API Client** — discovers repos from configured GitHub accounts/orgs, fetches clone URLs and metadata (size, last push date)
- **Sync Engine** — pulls/pushes skills, MCP configs, and synced settings to/from a Git sync repo. Auto-fetch on project open. Manual push per item or bulk push from a selected project
- **Clipboard Handler** — intercepts Ctrl+V at the app level on Windows, handles text and image paste directly into xterm.js, bypassing PowerShell's buggy clipboard behavior. On macOS, uses default system clipboard (Cmd+V works natively)
- **File Watcher** — watches repo files via chokidar or similar, feeds updates to the file explorer in the renderer
- **Repo Cleanup Scheduler** — runs daily, checks last-used timestamps against configurable inactivity threshold. Clean repos deleted silently. Dirty repos trigger Claude Code to generate a 1-3 sentence summary of uncommitted changes, then notify the user

### Renderer Process (React)

All UI components:

- **Terminal Panel** — xterm.js instances, each connected to a PTY via IPC
- **Tab/Split Layout Manager** — flexible drag-to-split layouts using a dock layout library (golden-layout or allotment). Supports side-by-side, stacked, 2x2 grid, main+sidebar, and any nested combination. Tabs can be terminals or markdown files
- **File Explorer** — tree view of repo files on the host filesystem (which is mounted into the container). Supports create, rename, delete operations
- **Git Changes Panel** — shows changed files with status indicators, per-file diff view (like VS Code's source control panel)
- **Repo Manager UI** — lists all repos with status badges, search/filter, filter tabs (All/Cloned/Cloud/Manual), one-click clone for cloud repos
- **Markdown Editor** — Monaco editor for text editing, toggle button to switch to rendered markdown preview
- **Skills/MCP Panel** — lists skills and MCP configs from sync repo and current project, per-item push button, bulk push with project picker
- **Config Dashboard** — in-app settings page for all configuration
- **Devcontainer Editor** — visual form for editing devcontainer.json (base image dropdown, tool checkboxes, port table, env var key-value pairs, startup commands, VS Code extensions)

### IPC Communication

Main ↔ Renderer communication via Electron IPC:

- Terminal data streams (PTY ↔ xterm.js)
- File system operations (read, write, watch events)
- Git operations (status, diff, commit)
- Container lifecycle commands (start, stop, rebuild)
- Sync operations (pull, push, conflict data)
- Clipboard paste events (Windows)

## External Systems

### Git Sync Repo

A Git repository (GitHub or Gitea) that stores shared configuration:

```
claude-sync/
├── skills/               # Claude Code skills
├── mcp-configs/          # MCP server configurations
└── settings/
    └── config.json       # Cross-machine synced settings
```

**Sync behavior:**

- Auto-fetch (pull) from sync repo when a project is opened
- Manual push — per skill/MCP item or bulk from a selected project
- Skills and MCPs are fetched into the project scope (project's `.claude/` directory)
- Conflict resolution: git-style merge. Conflicts shown in a merge UI within the app
- Push workflow: "Push this skill to sync" button per item, or "Push all from project" with a project picker to select which project to grab skills/MCPs from

### Local-Only State (NOT synced)

```
~/.claudeterm/
├── sync-meta.json         # Last sync timestamps per repo
├── machine-id             # Unique machine identifier
└── local-overrides.json   # Shell path, local paths, machine-specific settings
```

### GitHub API

- Discovers repositories from configured accounts and organizations
- Provides clone URLs, repo size, last activity metadata
- Authenticated via personal access token or OAuth

### Docker Engine

- Required dependency — must be installed (Docker Desktop on macOS/Windows)
- `@devcontainers/cli` handles all container operations
- Claude Code runs inside containers in dangerous mode (safe because containerized)

## UI Layout

### Structure

```
┌─────────────────────────────────────────────────────────────┐
│  Title Bar — app name, current project, container status,   │
│              sync status                                     │
├────┬──────────┬─────────────────────────────────────────────┤
│    │          │  Tab Bar — terminals + .md files, split/new  │
│ A  │          ├─────────────────────────────────────────────┤
│ c  │ Sidebar  │                                             │
│ t  │          │  Main Content Area                          │
│ i  │ Context- │  (terminals, markdown editor, splits)       │
│ v  │ dependent│                                             │
│ i  │          │  Flexible drag-to-split layouts:            │
│ t  │          │  side-by-side, stacked, 2x2 grid,          │
│ y  │          │  main+sidebar, any nested combo             │
│    │          │                                             │
│ B  │          │                                             │
│ a  │          │                                             │
│ r  │          │                                             │
├────┴──────────┴─────────────────────────────────────────────┤
│  Status Bar — container info, git branch, changes count,    │
│               forwarded ports                                │
└─────────────────────────────────────────────────────────────┘
```

### Activity Bar Icons

1. **Repositories** — repo list with status, clone, open
2. **File Explorer** — repo file tree, create/edit/delete files
3. **Git Changes** — changed files, diffs
4. **Skills & MCPs** — sync panel, push/pull controls
5. **Settings** (bottom) — config dashboard

### Split Layouts

Tabs can be dragged to any edge of any panel to split. Supported arrangements:

- Side-by-side (vertical split)
- Stacked (horizontal split)
- 2x2 grid
- Main + sidebar stack (one large, two small stacked)
- Main + bottom pair (one large top, two small bottom)
- Main + corner grid (one large, four small)
- Any nested combination — no depth limit

Dividers are draggable to resize panels.

## Feature Details

### Repository Manager

**Discovery:**

- Primary: GitHub API — fetches all repos from configured accounts/orgs
- Secondary: manual additions via "Add Repo" (for non-GitHub repos)

**Repo states:**

- **Active** (green) — container running, currently in use
- **Cloned** (blue) — on local disk, recently used
- **Stale** (orange) — past inactivity threshold, may have local changes
- **Cloud** (grey) — exists on GitHub but not cloned locally

**Actions:**

- One-click clone for cloud repos
- Open in ClaudeTerm (starts container + Claude Code terminal)
- Open in VS Code / Open in Cursor (uses the same devcontainer)
- Search and filter (All / Cloned / Cloud / Manual tabs)

### Auto-Cleanup System

**Configuration (synced):**

- Inactivity threshold — days before a repo is considered stale (default: 7)
- Max repo size for auto-deletion — repos above this size are never auto-deleted (default: 5 GB)

**Flow:**

1. Scheduler checks last-used timestamps daily
2. If a repo exceeds the inactivity threshold → check repo size against max threshold
3. If above max size → skip, never auto-delete
4. If below max size → check `git status`
5. **Clean (no local changes):** delete silently, log in activity feed
6. **Dirty (uncommitted changes):** invoke Claude Code to summarize changes in 1-3 sentences → show notification

**Notification actions (for dirty repos):**

- **Keep** — reset the inactivity timer, keep the repo
- **Commit & Delete** — auto-commit changes, push, then delete local copy
- **Delete Anyway** — discard local changes and delete
- **Snooze 3d** — postpone the decision

### Dev Container Integration

**Full devcontainer spec compliance** — same as VS Code:

- Port forwarding
- Features (additional tools/runtimes)
- Lifecycle hooks (postCreate, postStart, postAttach)
- Environment variables
- VS Code extensions (for "Open in VS Code/Cursor" workflow)

**Auto-generation:**

- Repos without `devcontainer.json` get one generated based on language detection
- Detection heuristics: package.json → Node, requirements.txt/pyproject.toml → Python, go.mod → Go, Cargo.toml → Rust, etc.
- Generated config is committed to the repo

**Visual devcontainer editor:**

- Base image — dropdown (Node 18/20/22, Python 3.11/3.12, Go 1.22, etc.)
- Extra tools — checkboxes (Docker-in-Docker, Git, GitHub CLI, databases, Redis, etc.)
- Ports — add/remove rows table
- Startup commands — text field (e.g. `npm install`)
- Environment variables — key-value table
- VS Code extensions — searchable list
- The editor reads/writes `devcontainer.json` behind the scenes — user never edits JSON directly

**Container lifecycle:**

- Start on project open (if not already running)
- Stop when project tab closed, or manually
- Rebuild via status bar button (when devcontainer.json changes)
- Delete when repo is auto-cleaned (container + image removed)

### Windows Clipboard Fix

The app intercepts paste at the Electron level on Windows:

- Listens for Ctrl+V keydown in the renderer
- Reads clipboard content via Electron's `clipboard` API (handles both text and images)
- For text: writes directly to the PTY input stream (bypasses PowerShell's clipboard handling)
- For images: converts to base64 or saves to temp file, pastes the path or inline data depending on context
- On macOS: no interception needed, Cmd+V works natively through xterm.js

### Markdown Editor

- **Edit mode:** Monaco editor with markdown syntax highlighting, full editor features (find/replace, minimap, etc.)
- **Preview mode:** rendered markdown view (using a markdown renderer like marked or remark)
- Toggle button in the tab header to switch between modes
- Opens when clicking a .md file in the file explorer

### Git Integration

- **Changed files panel** — sidebar view showing modified/added/deleted files with status icons
- **Per-file diff view** — opens in the main content area, side-by-side or inline diff (like VS Code)
- **Basic operations** — stage, unstage, commit, push, pull accessible from the panel

### Skills/MCP Sync Panel

- Lists skills and MCPs from the **sync repo** (cloud) and the **current project** (local)
- Per-item **↑ Push to sync** button
- Per-project **↑ Push all from project** with a project picker
- Auto-fetch from sync repo on project open → writes into project's Claude Code config
- Merge conflicts shown in a diff-style UI within the panel

### Config Dashboard

**Synced settings** (stored in sync repo, shared across machines):

- Cleanup inactivity threshold (days)
- Max repo size for auto-deletion (GB)
- GitHub accounts/organizations to discover repos from
- Sync repo URL
- Auto-push interval for sync (or manual only)

**Local settings** (per machine, NOT synced):

- Shell — auto-detected per OS (zsh on macOS, PowerShell on Windows), with optional override
- Repos directory path
- Docker socket path (if non-default)

## Platform Differences


| Feature         | macOS                        | Windows                             |
| --------------- | ---------------------------- | ----------------------------------- |
| Default shell   | zsh                          | PowerShell                          |
| Clipboard paste | Native Cmd+V (no fix needed) | Intercepted Ctrl+V (custom handler) |
| Docker          | Docker Desktop for Mac       | Docker Desktop for Windows          |
| App packaging   | DMG                          | NSIS installer / MSIX               |
| Auto-update     | electron-updater             | electron-updater                    |


## Dependencies

**Required on user's machine:**

- Docker Desktop (for dev containers)
- Git (for sync and repo operations)

**Bundled with the app:**

- Node.js runtime (via Electron)
- `@devcontainers/cli`
- xterm.js + node-pty
- Monaco editor

