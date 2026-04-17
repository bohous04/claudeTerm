# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev        # Start dev server (electron-vite dev, hot reload)
npm run build      # Production build to ./out/
npm run preview    # Preview production build

# Testing (Playwright Electron E2E)
npx electron-vite build && npx playwright test              # Build + run all tests
npx playwright test tests/container-tab-focus.spec.ts       # Run a single test file
npx playwright test --reporter=line                         # Compact output
```

After `npm install`, `electron-rebuild` runs automatically to compile node-pty against Electron's Node headers. If you add native dependencies, run `npm run postinstall` manually.

Clear stale builds with `rm -rf out node_modules/.vite` before `npm run dev` if the preload or main process changes aren't picked up.

## Architecture

Electron three-process model: **Main** (Node.js services) → **Preload** (IPC bridge) → **Renderer** (React UI).

### Main Process (`src/main/`)

Entry: `index.ts` creates the BrowserWindow and registers IPC handlers.

Services are standalone classes instantiated in `ipc-handlers.ts`:
- **PtyManager** — spawns shells via node-pty, supports local and `docker exec` for container terminals
- **FileService** — CRUD + chokidar file watching
- **GitService** — wraps git CLI (`execFile`), parses `--porcelain=v1` output
- **ContainerManager** — wraps `@devcontainers/cli`, manages container lifecycle
- **RepoManager** — GitHub API fetch, local clone tracking, last-used timestamps in `~/.claudeterm/`
- **ConfigService** — persists settings to `~/.claudeterm/config.json`, merges with defaults
- **SyncService** — git-based sync for skills/MCPs
- **CleanupScheduler** — daily check, respects size/inactivity thresholds

### Preload Bridge (`src/preload/`)

`types.ts` is the **single source of truth** for the IPC API shape (`ElectronAPI` interface). Both `index.ts` (bridge implementation) and renderer components reference it. When adding a new IPC method:
1. Add the method to the relevant interface in `types.ts`
2. Add the `ipcRenderer.invoke`/`send` call in `index.ts`
3. Add the `ipcMain.handle`/`on` handler in `main/ipc-handlers.ts`

All renderer code accesses IPC via `window.api.<namespace>.<method>()`. Never import Electron modules directly in renderer code.

### Renderer (`src/renderer/`)

React 18 + TypeScript. State lives in Zustand stores (`src/renderer/stores/`).

**App flow** (in `App.tsx`):
- No project open → `WelcomeScreen` (recent projects, open folder)
- Project opened → `DockerPrompt` (start container or skip)
- After choice → `DockLayout` (terminals, editors, diffs)

**DockLayout** uses a recursive tree structure (`PaneNode | SplitNode`) for nested splits. Tab types: `terminal`, `markdown`, `diff`. Each split node has its own draggable divider and ratio.

**Key conventions:**
- React hooks must all be declared before any early returns (DiffViewer learned this the hard way)
- `process` is not available in the renderer — use `window.api.window.platform` instead
- Zustand selectors that return new objects/arrays on every call cause infinite re-renders — use `useMemo` for derived data

## Theme

All colors defined as CSS custom properties in `global.css`. Gray backgrounds + orange (`#e8a048`) accent. Components use `var(--name)` exclusively — never hardcode colors except in the xterm.js terminal theme (in `TerminalComponent.tsx`).

Status bar text must use `var(--bg-primary)` (dark) on orange background for contrast.

## Testing

Tests use Playwright's Electron integration (`_electron` from `playwright`) to launch the full app and interact with it via DOM selectors. Tests live in `tests/` and require a production build first (`npx electron-vite build`).

Tests launch the app from `out/main/index.js`, so always build before running tests. Some tests depend on Docker containers being running — they skip gracefully when no containers are available.

**After every code change, build and run the test suite to verify nothing is broken:**
```bash
npx electron-vite build && npx playwright test
```

## Workflow

Before every commit, run `/simplify` to review changed code for reuse, quality, and efficiency.

## IPC Namespaces

`terminal` · `window` · `clipboard` · `file` · `git` · `repo` · `config` · `sync` · `container` · `cleanup` · `updater`

Each namespace corresponds to a main process service and a section in `preload/types.ts`.

## Release & Secrets — Security Rules

**This repo is public.** The release pipeline uses Apple Developer ID signing + notarization credentials stored as GitHub Environment secrets on the `production` environment. The following rules are non-negotiable:

1. **Never commit signing material to the repo.** No `.p12`, no private keys, no Apple passwords, no `.env` files with credentials. The only Apple file permitted in the tree is `build/entitlements.mac.plist` (XML capability declarations, no secrets).
2. **Never add `pull_request_target` as a workflow trigger.** It runs with secrets in the forked PR's code context — the canonical supply-chain attack on public repos. Use `pull_request` (no secrets for forks) or `push` on tags only.
3. **Pin third-party GitHub Actions to a full commit SHA** (e.g. `some-org/some-action@abc123...`). Only first-party `actions/*` may be pinned to a major version (`@v4`). A third-party action pinned to `@v1` can push a malicious update that runs with the release's secrets.
4. **Never `echo` a secret, or interpolate it into a shell string**. Pass via `env:` only. GitHub auto-masks known secret values in logs, but custom encoding (base64, hex, URL-encoded) bypasses the mask. If a step needs to decode a secret, the decoded value must not leave that step.
5. **Release workflow is tag-triggered (`v*`) only**, lives in `.github/workflows/release.yml`, and declares `environment: production`. The environment requires manual reviewer approval and restricts deployments to the `v*` tag pattern. Do not remove these guards or move secrets to the repo level.
6. **Rotate secrets on suspicion.** App-specific password → appleid.apple.com. `.p12` → developer.apple.com. Both rotations are web-UI only and take minutes.

Full background and rationale lives in `docs/superpowers/specs/2026-04-17-auto-update-design.md` §7.3–7.5.
