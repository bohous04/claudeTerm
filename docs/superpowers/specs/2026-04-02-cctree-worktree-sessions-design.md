# cctree: Git Worktree Sessions for Concurrent Claude Code

**Date:** 2026-04-02
**Status:** Draft

## Problem

When running multiple Claude Code sessions inside a dev container, they all share the same `/workspaces/<project>` directory. Concurrent file edits cause conflicts and unpredictable behavior.

## Solution

A user-initiated `cctree` command that creates isolated git worktree sessions, orchestrated by ClaudeTerm's main process with full sidebar visibility and lifecycle management.

---

## 1. WorktreeManager Service

New service: `src/main/worktree-manager.ts`, instantiated in `ipc-handlers.ts`.

### Session State

```typescript
interface WorktreeSession {
  id: string                // unique session ID (uuid)
  name: string              // user-provided, e.g. "fix-auth-bug"
  branch: string            // cc/<name>
  worktreePath: string      // /workspaces/.worktrees/<name>
  terminalId: string | null // linked terminal tab (null if dormant)
  status: 'active' | 'dormant'
  createdAt: number
}
```

### Responsibilities

- `create(containerId, projectPath, name)` — runs `git worktree add /workspaces/.worktrees/<name> -b cc/<name>` via `docker exec`. Returns new session.
- `resume(sessionId, containerId)` — opens terminal in existing worktree, sets status to active.
- `list(containerId)` — returns all sessions for a project. Syncs with `git worktree list` to recover dormant sessions from disk.
- `remove(sessionId, containerId)` — runs `git worktree remove`, deletes branch.
- `resolve(sessionId, action)` — handles merge/rebase/discard/stash/keep on session end.

State is in-memory during the app session. Dormant worktrees survive on disk — `git worktree list` inside the container recovers them on next `list()` call.

---

## 2. `cctree` Command Interception

### Alias Injection

During container setup (alongside the existing `cc` alias), inject:

```bash
alias cctree='echo -ne "\x1b]7777;cctree-request;$$\x07" && sleep 999999'
```

### Interception Flow

PtyManager intercepts the `\x1b]7777;cctree-request` OSC sequence in the terminal data stream before it reaches xterm.js:

1. Strips the sequence from output (user never sees it)
2. Emits `worktree:session-request` event to the renderer
3. Renderer shows the session picker modal
4. User picks "resume" or "create new + name"
5. Main process creates/validates worktree via WorktreeManager
6. Kills the sleeping `cctree` process in the original terminal (`docker exec kill <pid>` using the PID captured in the OSC sequence)
7. Opens a new terminal tab `cd`'d into the worktree path with `cc` auto-launched

### CC Session Tracking

The `cc` alias (both regular and worktree versions) is wrapped with OSC start/stop signals:

```bash
alias cc='echo -ne "\x1b]7777;cc-start;$TERM_ID\x07" && su -l claudeuser -c "claude --dangerously-skip-permissions" ; echo -ne "\x1b]7777;cc-stop;$TERM_ID\x07"'
```

PtyManager intercepts both signals and updates session status in the worktree store. `TERM_ID` is set as an environment variable by PtyManager when spawning each container terminal. Note: the OSC echo commands run in the outer bash shell (not inside `su -l claudeuser`), so `$TERM_ID` is available from the PtyManager-injected env.

---

## 3. Session Picker Modal

Triggered when `cctree` is intercepted. New component: `src/renderer/components/modals/SessionPickerModal.tsx`.

### Behavior

**If dormant worktree sessions exist:**
- List of existing sessions: name, branch, age (e.g. "fix-auth-bug — `cc/fix-auth-bug` — 2 hours ago")
- Each clickable to resume
- "Create new session" button at the bottom

**If no dormant sessions:**
- Skips straight to the name prompt

### Name Prompt

- Text input: "What are you working on?"
- Placeholder: e.g. "fix-auth-bug"
- Validation: no spaces, no duplicate names, valid git branch characters
- Creates branch `cc/<name>` from current HEAD of main checkout

Follows existing modal patterns (like DockerPrompt).

---

## 4. Sidebar CC Sessions Panel

New collapsible section in the sidebar, below the file tree. Scoped to the active project.

### Layout

```
▼ Claude Code Sessions
  ● main checkout          (active — terminal 1)
  ● fix-auth-bug           (active — terminal 3)
  ○ refactor-api           (dormant)
  ○ add-tests              (dormant)

  [Switch Project ▾]
```

### Visual Indicators

- `●` filled circle (orange accent) = active session (CC running, linked to a terminal tab)
- `○` hollow circle = dormant session (worktree on disk, no terminal attached)
- Main checkout sessions show as "main checkout" — not a worktree, just `cc` running in `/workspaces/<project>`

### Interactions

- **Click active session** → focuses its terminal tab
- **Click dormant session** → resumes it (opens terminal in worktree, launches `cc`)
- **Right-click/context menu on worktree session** → merge/rebase/discard/stash/delete worktree
- **"Switch Project" dropdown** → shows all projects with running containers, switches the panel view

### State Source

New Zustand store: `src/renderer/stores/worktree-store.ts`. Syncs with WorktreeManager via IPC.

---

## 5. Session End — Merge/Resolve Flow

When a worktree terminal tab is closed (or CC process exits), ClaudeTerm shows a modal.

### Modal: "Session `fix-auth-bug` ended"

```
Branch cc/fix-auth-bug has 3 commits ahead of main.

  [ Merge ]  [ Rebase ]  [ Discard ]  [ Stash ]  [ Keep ]
```

### Actions

- **Merge** — `git checkout main && git merge cc/fix-auth-bug` in the container. If conflicts, drops user into main checkout terminal with conflict markers. Cleans up worktree + branch on success.
- **Rebase** — `git rebase main cc/fix-auth-bug` then fast-forward merge to main. Same conflict handling. Cleans up on success.
- **Discard** — `git worktree remove --force` + `git branch -D cc/fix-auth-bug`. Shows confirmation dialog first: "This will delete all changes. Are you sure?"
- **Stash** — `git stash push` inside the worktree (message: `cctree: fix-auth-bug`), then removes worktree. Stash accessible from main checkout. Session disappears from sidebar.
- **Keep** — Does nothing. Worktree stays on disk, session becomes dormant in sidebar. Resumable via `cctree` or sidebar click.

**Default on dismiss:** Keep (closing modal without picking defaults to keeping the worktree).

---

## 6. IPC API

### New Namespace: `worktree`

Added to `src/preload/types.ts`:

```typescript
interface WorktreeAPI {
  list(containerId: string): Promise<WorktreeSession[]>
  create(containerId: string, projectPath: string, name: string): Promise<WorktreeSession>
  resume(sessionId: string): Promise<void>
  resolve(sessionId: string, action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep'): Promise<ResolveResult>
  remove(sessionId: string): Promise<void>
  listProjects(): Promise<{ projectPath: string; projectName: string; containerId: string }[]>
}

interface ResolveResult {
  success: boolean
  conflicts?: string[]  // file paths with conflicts (merge/rebase only)
}
```

---

## 7. Container Setup Changes

### Modified: `container-manager.ts`

During the existing alias injection step, also inject:
- `cctree` alias (OSC trigger + sleep)
- Updated `cc` alias with start/stop OSC signals
- `TERM_ID` environment variable per terminal session

### Modified: `pty-manager.ts`

- OSC sequence parser in the data handler — strips `\x1b]7777;...\x07` patterns before forwarding to renderer
- Emits typed events: `cctree-request`, `cc-start`, `cc-stop`
- Sets `TERM_ID` env var when spawning container terminals

---

## 8. New Files

| File | Purpose |
|------|---------|
| `src/main/worktree-manager.ts` | WorktreeManager service |
| `src/renderer/stores/worktree-store.ts` | Zustand store for session state |
| `src/renderer/components/sidebar/CCSessionsPanel.tsx` | Sidebar sessions panel |
| `src/renderer/components/modals/SessionPickerModal.tsx` | Create/resume session picker |
| `src/renderer/components/modals/SessionResolveModal.tsx` | Merge/rebase/discard/stash/keep prompt |

## 9. Modified Files

| File | Change |
|------|--------|
| `src/main/ipc-handlers.ts` | Instantiate WorktreeManager, register `worktree` IPC handlers |
| `src/main/pty-manager.ts` | OSC parser, TERM_ID injection, event emission |
| `src/main/container-manager.ts` | Updated alias injection (cc + cctree) |
| `src/preload/types.ts` | Add WorktreeAPI to ElectronAPI interface |
| `src/preload/index.ts` | Add worktree IPC bridge methods |
| `src/renderer/components/sidebar/Sidebar.tsx` | Include CCSessionsPanel |
| `src/renderer/components/dock/DockLayout.tsx` | Handle worktree terminal tab creation from session picker |
