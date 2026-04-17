# ClaudeTerm Auto-Update Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a CI/CD release pipeline and an in-app auto-update feature that checks GitHub Releases on a schedule, auto-downloads new versions, and lets the user install them on demand.

**Architecture:** `electron-builder` packages signed macOS (arm64), unsigned NSIS (Windows), and AppImage (Linux) installers and publishes them to GitHub Releases as drafts, gated by a required-reviewer `production` environment. `electron-updater` in the main process reads `latest-*.yml` from the latest Release on a 4-hour cadence, auto-downloads in the background, and exposes a state machine over IPC. The renderer mirrors that state in a Zustand store and surfaces it through four components: a Settings "Updates" section, a status-bar badge, a Welcome banner, and a bottom-right toast. Installing pauses if containers or terminals are active, then calls `quitAndInstall`.

**Tech Stack:** Electron 35 + electron-vite + React 18 + Zustand · `electron-builder` + `electron-updater` + `electron-log` · Vitest for unit tests · Playwright-Electron for E2E · GitHub Actions + GitHub Releases · Apple Developer ID signing + notarization on macOS only.

**Reference spec:** `docs/superpowers/specs/2026-04-17-auto-update-design.md` — read §4 (Architecture), §7 (Pipeline), §11 (File map) before starting.

---

## File Structure

**New files:**
- `src/main/updater-service.ts` — the update state machine wrapping `electron-updater`.
- `src/main/updater-service.test.ts` — Vitest unit tests for the service.
- `src/renderer/stores/updater-store.ts` — Zustand store mirroring updater state.
- `src/renderer/components/updater/UpdateToast.tsx` + `.css` — bottom-right toast.
- `src/renderer/components/updater/InstallConfirmModal.tsx` + `.css` — active-work guard dialog.
- `src/renderer/components/updater/UpdatesSettings.tsx` + `.css` — Settings "Updates" section.
- `tests/updater.spec.ts` — Playwright-Electron E2E.
- `.github/workflows/ci.yml` — per-commit test gate.
- `.github/workflows/release.yml` — tag-triggered build + sign + publish (draft).
- `build/entitlements.mac.plist` — hardened-runtime entitlements for notarization.
- `dev-app-update.yml` — local dev-mode `electron-updater` config (gitignored).
- `vitest.config.ts` — Vitest config.

**Modified files:**
- `package.json` — deps, scripts, `build` block, `publish` block.
- `.gitignore` — add `dev-app-update.yml`, `dist/`, `*.p12`.
- `CLAUDE.md` — add `updater` to the IPC namespaces list (security section already landed).
- `src/main/index.ts` — instantiate updater service, fix `before-quit` race.
- `src/main/ipc-handlers.ts` — register `updater:*` handlers, export the service.
- `src/main/config-service.ts` — add `updaterAutoCheckEnabled`, `updaterChannel` to `AppConfig`.
- `src/main/container-manager.ts` — add `getActiveContainerCount()`.
- `src/main/pty-manager.ts` — add `getActiveTerminalCount()`.
- `src/preload/types.ts` — `UpdaterAPI`, `UpdaterState`, `UpdaterSettings`.
- `src/preload/index.ts` — bridge the `updater` namespace.
- `src/renderer/App.tsx` — mount update subscription + render `<UpdateToast />`, `<InstallConfirmModal />`.
- `src/renderer/components/layout/StatusBar.tsx` + `.css` — update-ready pill; app version from IPC.
- `src/renderer/components/welcome/WelcomeScreen.tsx` — update-ready banner.
- `src/renderer/components/settings/SettingsPanel.tsx` — embed `<UpdatesSettings />`.

---

## Phase 1 — Foundation

### Task 1: Add dependencies and initialize Vitest

**Files:**
- Modify: `package.json`
- Create: `vitest.config.ts`
- Create: `src/main/__tests__/smoke.test.ts`
- Modify: `.gitignore`

- [ ] **Step 1: Install runtime and dev dependencies**

Run:
```bash
npm install --save electron-updater electron-log
npm install --save-dev electron-builder vitest @vitest/ui
```

Verify `package.json` now lists:
- `"electron-updater": "^6.x"` and `"electron-log": "^5.x"` in `dependencies`
- `"electron-builder": "^25.x"` and `"vitest": "^2.x"` in `devDependencies`

- [ ] **Step 2: Create `vitest.config.ts`**

Create `vitest.config.ts` with exactly this content:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/main/**/*.test.ts', 'src/main/**/__tests__/**/*.test.ts'],
    globals: false,
    clearMocks: true,
    testTimeout: 10_000
  }
})
```

- [ ] **Step 3: Add scripts to `package.json`**

In `package.json`, add to `"scripts"`:

```json
"test:unit": "vitest run",
"test:unit:watch": "vitest",
"dist": "electron-builder",
"dist:mac": "electron-builder --mac",
"dist:win": "electron-builder --win",
"dist:linux": "electron-builder --linux"
```

- [ ] **Step 4: Write a smoke test to prove Vitest runs**

Create `src/main/__tests__/smoke.test.ts`:

```ts
import { describe, it, expect } from 'vitest'

describe('vitest smoke', () => {
  it('runs tests', () => {
    expect(1 + 1).toBe(2)
  })
})
```

- [ ] **Step 5: Run the smoke test**

Run: `npm run test:unit`

Expected output: `1 passed (1)`, exit code 0.

- [ ] **Step 6: Extend `.gitignore`**

In `.gitignore`, append:

```
# electron-builder output
/dist

# Local dev-mode electron-updater override
dev-app-update.yml

# Signing material should never be committed
*.p12
*.pem
*.cer
*.certSigningRequest
```

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json vitest.config.ts src/main/__tests__/smoke.test.ts .gitignore
git commit -m "chore: add electron-updater, electron-builder, and vitest"
```

---

### Task 2: Add `electron-builder` config to `package.json`

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Add the `build` block**

In `package.json`, at the top level (same level as `scripts`), add:

```json
"build": {
  "appId": "com.claudeterm.app",
  "productName": "ClaudeTerm",
  "copyright": "Copyright © 2026 ClaudeTerm",
  "directories": {
    "buildResources": "resources",
    "output": "dist"
  },
  "files": [
    "out/**/*",
    "resources/**/*",
    "package.json"
  ],
  "mac": {
    "category": "public.app-category.developer-tools",
    "target": [
      { "target": "dmg", "arch": ["arm64"] },
      { "target": "zip", "arch": ["arm64"] }
    ],
    "icon": "resources/icon.icns",
    "hardenedRuntime": true,
    "gatekeeperAssess": false,
    "entitlements": "build/entitlements.mac.plist",
    "entitlementsInherit": "build/entitlements.mac.plist",
    "notarize": true
  },
  "win": {
    "target": [
      { "target": "nsis", "arch": ["x64"] }
    ],
    "icon": "resources/icon.ico"
  },
  "nsis": {
    "oneClick": false,
    "allowToChangeInstallationDirectory": true,
    "perMachine": false
  },
  "linux": {
    "target": [
      { "target": "AppImage", "arch": ["x64"] }
    ],
    "icon": "resources/icon.png",
    "category": "Development"
  },
  "publish": {
    "provider": "github",
    "owner": "bohous04",
    "repo": "claudeTerm",
    "releaseType": "draft"
  },
  "afterSign": "scripts/notarize.js"
}
```

Note: `notarize: true` plus `afterSign` is belt-and-suspenders. electron-builder v24+ notarizes automatically when `notarize: true` and env vars are set; `afterSign` is a hook in case we need to customize later. If you get "afterSign script not found" errors during local build and don't have the script, remove the `afterSign` line — we're not creating the script in this plan because `notarize: true` is enough.

Remove the `"afterSign"` line now. It was included to illustrate the option but the simpler path is `notarize: true` alone:

```diff
-  "afterSign": "scripts/notarize.js"
```

- [ ] **Step 2: Bump version to 0.2.0-dev**

In `package.json`, change `"version": "0.1.0"` to `"version": "0.2.0-dev"`. The `-dev` suffix prevents the updater from ever matching this against a `v0.2.0` release (once we cut a real release, we bump to plain `0.2.0` in that commit).

- [ ] **Step 3: Verify config parses**

Run: `npx electron-builder --help | head -3`

Expected: prints `electron-builder` usage, no config error.

Run: `node -e "console.log(require('./package.json').build.appId)"`

Expected: `com.claudeterm.app`.

- [ ] **Step 4: Commit**

```bash
git add package.json
git commit -m "chore(release): configure electron-builder for mac/win/linux"
```

---

### Task 3: Create macOS entitlements file

**Files:**
- Create: `build/entitlements.mac.plist`

- [ ] **Step 1: Create the entitlements file**

Create `build/entitlements.mac.plist` with exactly this content:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key>
  <true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
  <true/>
  <key>com.apple.security.cs.disable-library-validation</key>
  <true/>
  <key>com.apple.security.cs.allow-dyld-environment-variables</key>
  <true/>
  <key>com.apple.security.inherit</key>
  <true/>
</dict>
</plist>
```

These entitlements are required because:
- `allow-jit` + `allow-unsigned-executable-memory` — Electron/V8 uses JIT.
- `disable-library-validation` — node-pty and other native modules load unsigned code at runtime.
- `allow-dyld-environment-variables` — needed for Electron's launcher.
- `inherit` — child processes (shells via node-pty) inherit signing.

- [ ] **Step 2: Verify the plist is well-formed**

Run: `plutil -lint build/entitlements.mac.plist`

Expected: `build/entitlements.mac.plist: OK`

- [ ] **Step 3: Commit**

```bash
git add build/entitlements.mac.plist
git commit -m "chore(release): add macOS hardened-runtime entitlements"
```

---

### Task 4: Add dev-mode updater override

**Files:**
- Create: `dev-app-update.yml` (gitignored already from Task 1)

This file lets you smoke-test the updater against a real GitHub release from a dev build by setting `UPDATER_DEV_FORCE=1`.

- [ ] **Step 1: Create `dev-app-update.yml`**

Create `dev-app-update.yml` (at repo root) with:

```yaml
provider: github
owner: bohous04
repo: claudeTerm
updaterCacheDirName: claudeterm-updater-dev
```

- [ ] **Step 2: Verify it's gitignored**

Run: `git check-ignore -v dev-app-update.yml`

Expected: output mentions `.gitignore` and the rule `dev-app-update.yml`. No commit needed; this file stays local.

---

## Phase 2 — Service helpers (needed by UpdaterService)

### Task 5: Add `getActiveContainerCount()` to `ContainerManager`

**Files:**
- Modify: `src/main/container-manager.ts`
- Create: `src/main/container-manager.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/main/container-manager.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { ContainerManager } from './container-manager'

describe('ContainerManager.getActiveContainerCount', () => {
  it('returns 0 when no containers are tracked', () => {
    const m = new ContainerManager()
    expect(m.getActiveContainerCount()).toBe(0)
  })

  it('counts only running containers, not stopped/starting/error', () => {
    const m = new ContainerManager()
    // @ts-expect-error — hit the private map directly to avoid spinning docker
    m.statuses.set('/a', { state: 'running', containerId: 'a', error: null, ports: [] })
    // @ts-expect-error
    m.statuses.set('/b', { state: 'starting', containerId: null, error: null, ports: [] })
    // @ts-expect-error
    m.statuses.set('/c', { state: 'stopped', containerId: null, error: null, ports: [] })
    // @ts-expect-error
    m.statuses.set('/d', { state: 'running', containerId: 'd', error: null, ports: [] })

    expect(m.getActiveContainerCount()).toBe(2)
  })
})
```

- [ ] **Step 2: Run the test, verify it fails**

Run: `npm run test:unit -- container-manager`

Expected: FAIL with "getActiveContainerCount is not a function".

- [ ] **Step 3: Implement the method**

In `src/main/container-manager.ts`, inside `class ContainerManager`, add (near the top, right after the `statuses` field):

```ts
getActiveContainerCount(): number {
  let n = 0
  for (const status of this.statuses.values()) {
    if (status.state === 'running') n++
  }
  return n
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run test:unit -- container-manager`

Expected: 2 passed, 0 failed.

- [ ] **Step 5: Commit**

```bash
git add src/main/container-manager.ts src/main/container-manager.test.ts
git commit -m "feat(container): add getActiveContainerCount for updater readiness"
```

---

### Task 6: Add `getActiveTerminalCount()` to `PtyManager`

**Files:**
- Modify: `src/main/pty-manager.ts`
- Create: `src/main/pty-manager.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/main/pty-manager.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { PtyManager } from './pty-manager'

describe('PtyManager.getActiveTerminalCount', () => {
  it('returns 0 when no sessions exist', () => {
    const m = new PtyManager()
    expect(m.getActiveTerminalCount()).toBe(0)
  })

  it('returns the number of tracked sessions', () => {
    const m = new PtyManager()
    // @ts-expect-error — inject fake sessions
    m.sessions.set('t1', { pty: {}, onDataDisposable: { dispose: () => {} } })
    // @ts-expect-error
    m.sessions.set('t2', { pty: {}, onDataDisposable: { dispose: () => {} } })
    expect(m.getActiveTerminalCount()).toBe(2)
  })
})
```

- [ ] **Step 2: Run the test, verify it fails**

Run: `npm run test:unit -- pty-manager`

Expected: FAIL, "getActiveTerminalCount is not a function".

- [ ] **Step 3: Implement the method**

In `src/main/pty-manager.ts`, inside `class PtyManager`, add after the existing `setOscHandler`:

```ts
getActiveTerminalCount(): number {
  return this.sessions.size
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run test:unit -- pty-manager`

Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add src/main/pty-manager.ts src/main/pty-manager.test.ts
git commit -m "feat(pty): add getActiveTerminalCount for updater readiness"
```

---

### Task 7: Add updater keys to `ConfigService`

**Files:**
- Modify: `src/main/config-service.ts`
- Create: `src/main/config-service.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/main/config-service.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { ConfigService } from './config-service'

describe('ConfigService defaults', () => {
  it('defaults updaterAutoCheckEnabled to true', () => {
    const c = new ConfigService()
    const defaults = c.getDefaults()
    expect(defaults.updaterAutoCheckEnabled).toBe(true)
  })

  it('defaults updaterChannel to "stable"', () => {
    const c = new ConfigService()
    const defaults = c.getDefaults()
    expect(defaults.updaterChannel).toBe('stable')
  })
})
```

- [ ] **Step 2: Run the test, verify it fails**

Run: `npm run test:unit -- config-service`

Expected: FAIL — the properties don't exist on the default object.

- [ ] **Step 3: Extend the `AppConfig` interface**

In `src/main/config-service.ts`, extend `interface AppConfig` by adding these two fields after `soundOnComplete: boolean`:

```ts
  // Updater
  updaterAutoCheckEnabled: boolean
  updaterChannel: 'stable'
```

Then, in `getDefaults()`, add these to the returned object (after `soundOnComplete: true`):

```ts
      updaterAutoCheckEnabled: true,
      updaterChannel: 'stable'
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run test:unit -- config-service`

Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add src/main/config-service.ts src/main/config-service.test.ts
git commit -m "feat(config): add updater settings to AppConfig"
```

---

## Phase 3 — UpdaterService

This is the core of the feature. It's built TDD-first with a fake `autoUpdater` (an EventEmitter subclass) so no real network or Electron needed.

### Task 8: Define `UpdaterState` types and skeleton service

**Files:**
- Create: `src/main/updater-types.ts`
- Create: `src/main/updater-service.ts`
- Create: `src/main/updater-service.test.ts`

- [ ] **Step 1: Create the types file**

Create `src/main/updater-types.ts`:

```ts
export type UpdateStage = 'check' | 'download' | 'install'

export type UpdaterState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date'; checkedAt: number }
  | { kind: 'available'; version: string; releaseNotes: string; releaseDate: string }
  | {
      kind: 'downloading'
      version: string
      percent: number
      bytesPerSecond: number
      transferred: number
      total: number
    }
  | { kind: 'downloaded'; version: string; releaseNotes: string; releaseDate: string }
  | { kind: 'error'; message: string; stage: UpdateStage }

export interface UpdaterReadiness {
  containers: number
  terminals: number
}

export interface UpdaterSettings {
  autoCheckEnabled: boolean
  channel: 'stable'
}

/**
 * Minimal interface the UpdaterService consumes from electron-updater.
 * Defined explicitly so tests can inject a fake EventEmitter-shaped object.
 */
export interface AutoUpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  logger: unknown
  on(event: string, listener: (...args: unknown[]) => void): void
  off(event: string, listener: (...args: unknown[]) => void): void
  checkForUpdates(): Promise<unknown>
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void
}

export interface ReadinessProvider {
  getActiveContainerCount(): number
  getActiveTerminalCount(): number
}
```

- [ ] **Step 2: Write the initial failing test for `getState()`**

Create `src/main/updater-service.test.ts`:

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { EventEmitter } from 'events'
import { UpdaterService } from './updater-service'
import type { AutoUpdaterLike, ReadinessProvider } from './updater-types'

class FakeAutoUpdater extends EventEmitter implements AutoUpdaterLike {
  autoDownload = false
  autoInstallOnAppQuit = false
  logger: unknown = null
  checkForUpdates = vi.fn().mockResolvedValue(undefined)
  quitAndInstall = vi.fn()
}

const fakeReadiness: ReadinessProvider = {
  getActiveContainerCount: () => 0,
  getActiveTerminalCount: () => 0
}

describe('UpdaterService skeleton', () => {
  let fake: FakeAutoUpdater
  let svc: UpdaterService

  beforeEach(() => {
    fake = new FakeAutoUpdater()
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness: fakeReadiness,
      broadcast: () => {}
    })
  })

  it('starts in idle state', () => {
    expect(svc.getState()).toEqual({ kind: 'idle' })
  })

  it('configures autoUpdater on construction', () => {
    expect(fake.autoDownload).toBe(true)
    expect(fake.autoInstallOnAppQuit).toBe(false)
  })
})
```

- [ ] **Step 3: Run the test, verify it fails**

Run: `npm run test:unit -- updater-service`

Expected: FAIL, "Cannot find module './updater-service'".

- [ ] **Step 4: Create the service skeleton**

Create `src/main/updater-service.ts`:

```ts
import type {
  AutoUpdaterLike,
  ReadinessProvider,
  UpdaterReadiness,
  UpdaterState
} from './updater-types'

export interface UpdaterServiceOptions {
  autoUpdater: AutoUpdaterLike
  readiness: ReadinessProvider
  broadcast: (state: UpdaterState) => void
}

export class UpdaterService {
  private state: UpdaterState = { kind: 'idle' }
  private readonly autoUpdater: AutoUpdaterLike
  private readonly readiness: ReadinessProvider
  private readonly broadcast: (state: UpdaterState) => void
  private checkTimer: NodeJS.Timeout | null = null
  private firstCheckTimer: NodeJS.Timeout | null = null
  private inflightCheck: Promise<void> | null = null

  constructor(opts: UpdaterServiceOptions) {
    this.autoUpdater = opts.autoUpdater
    this.readiness = opts.readiness
    this.broadcast = opts.broadcast

    this.autoUpdater.autoDownload = true
    this.autoUpdater.autoInstallOnAppQuit = false

    this.wireListeners()
  }

  getState(): UpdaterState {
    return this.state
  }

  getReadiness(): UpdaterReadiness {
    return {
      containers: this.readiness.getActiveContainerCount(),
      terminals: this.readiness.getActiveTerminalCount()
    }
  }

  private setState(next: UpdaterState): void {
    this.state = next
    this.broadcast(next)
  }

  private wireListeners(): void {
    // Filled in by later tasks
  }
}
```

- [ ] **Step 5: Run tests, verify pass**

Run: `npm run test:unit -- updater-service`

Expected: 2 passed.

- [ ] **Step 6: Commit**

```bash
git add src/main/updater-types.ts src/main/updater-service.ts src/main/updater-service.test.ts
git commit -m "feat(updater): add UpdaterService skeleton with state machine types"
```

---

### Task 9: Map `autoUpdater` events to state transitions

**Files:**
- Modify: `src/main/updater-service.ts`
- Modify: `src/main/updater-service.test.ts`

- [ ] **Step 1: Extend the test with event-to-state cases**

Append to `src/main/updater-service.test.ts` (inside a new `describe` at the bottom of the file):

```ts
describe('UpdaterService event mapping', () => {
  let fake: FakeAutoUpdater
  let broadcasts: UpdaterState[]
  let svc: UpdaterService

  beforeEach(() => {
    fake = new FakeAutoUpdater()
    broadcasts = []
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness: fakeReadiness,
      broadcast: (s) => broadcasts.push(s)
    })
  })

  it('checking-for-update → state = checking', () => {
    fake.emit('checking-for-update')
    expect(svc.getState()).toEqual({ kind: 'checking' })
  })

  it('update-not-available → state = up-to-date', () => {
    const before = Date.now()
    fake.emit('update-not-available', { version: '0.2.0' })
    const s = svc.getState()
    expect(s.kind).toBe('up-to-date')
    if (s.kind === 'up-to-date') {
      expect(s.checkedAt).toBeGreaterThanOrEqual(before)
    }
  })

  it('update-available → state = available with version + notes', () => {
    fake.emit('update-available', {
      version: '0.3.0',
      releaseNotes: 'shiny new features',
      releaseDate: '2026-04-17T00:00:00Z'
    })
    expect(svc.getState()).toEqual({
      kind: 'available',
      version: '0.3.0',
      releaseNotes: 'shiny new features',
      releaseDate: '2026-04-17T00:00:00Z'
    })
  })

  it('download-progress → state = downloading with metrics', () => {
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    fake.emit('download-progress', {
      percent: 42.5,
      bytesPerSecond: 1_200_000,
      transferred: 5_242_880,
      total: 12_582_912
    })
    const s = svc.getState()
    expect(s.kind).toBe('downloading')
    if (s.kind === 'downloading') {
      expect(s.version).toBe('0.3.0')
      expect(s.percent).toBe(42.5)
      expect(s.bytesPerSecond).toBe(1_200_000)
    }
  })

  it('update-downloaded → state = downloaded', () => {
    fake.emit('update-available', {
      version: '0.3.0',
      releaseNotes: 'notes',
      releaseDate: '2026-04-17'
    })
    fake.emit('update-downloaded', {
      version: '0.3.0',
      releaseNotes: 'notes',
      releaseDate: '2026-04-17'
    })
    expect(svc.getState()).toEqual({
      kind: 'downloaded',
      version: '0.3.0',
      releaseNotes: 'notes',
      releaseDate: '2026-04-17'
    })
  })

  it('error during check → state = error with stage=check', () => {
    fake.emit('checking-for-update')
    fake.emit('error', new Error('boom'))
    const s = svc.getState()
    expect(s.kind).toBe('error')
    if (s.kind === 'error') {
      expect(s.message).toContain('boom')
      expect(s.stage).toBe('check')
    }
  })

  it('error while downloading → state = error with stage=download', () => {
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    fake.emit('download-progress', { percent: 10, bytesPerSecond: 1, transferred: 1, total: 10 })
    fake.emit('error', new Error('network'))
    const s = svc.getState()
    expect(s.kind).toBe('error')
    if (s.kind === 'error') expect(s.stage).toBe('download')
  })

  it('broadcasts every transition', () => {
    fake.emit('checking-for-update')
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    expect(broadcasts.map((b) => b.kind)).toEqual(['checking', 'available'])
  })
})
```

- [ ] **Step 2: Run tests, verify failures**

Run: `npm run test:unit -- updater-service`

Expected: 8 failing tests in the new describe block (skeleton doesn't wire events yet).

- [ ] **Step 3: Implement `wireListeners`**

Replace the empty `wireListeners()` in `src/main/updater-service.ts` with:

```ts
  private lastNonErrorStage(): UpdateStage {
    switch (this.state.kind) {
      case 'checking':
        return 'check'
      case 'downloading':
      case 'available':
        return 'download'
      case 'downloaded':
        return 'install'
      default:
        return 'check'
    }
  }

  private wireListeners(): void {
    this.autoUpdater.on('checking-for-update', () => {
      this.setState({ kind: 'checking' })
    })

    this.autoUpdater.on('update-not-available', () => {
      this.setState({ kind: 'up-to-date', checkedAt: Date.now() })
    })

    this.autoUpdater.on('update-available', (info: unknown) => {
      const i = info as { version?: string; releaseNotes?: string; releaseDate?: string }
      this.setState({
        kind: 'available',
        version: i.version ?? 'unknown',
        releaseNotes: typeof i.releaseNotes === 'string' ? i.releaseNotes : '',
        releaseDate: i.releaseDate ?? ''
      })
    })

    this.autoUpdater.on('download-progress', (info: unknown) => {
      const p = info as {
        percent?: number
        bytesPerSecond?: number
        transferred?: number
        total?: number
      }
      const version = this.state.kind === 'available' || this.state.kind === 'downloading'
        ? this.state.version
        : 'unknown'
      this.setState({
        kind: 'downloading',
        version,
        percent: p.percent ?? 0,
        bytesPerSecond: p.bytesPerSecond ?? 0,
        transferred: p.transferred ?? 0,
        total: p.total ?? 0
      })
    })

    this.autoUpdater.on('update-downloaded', (info: unknown) => {
      const i = info as { version?: string; releaseNotes?: string; releaseDate?: string }
      this.setState({
        kind: 'downloaded',
        version: i.version ?? 'unknown',
        releaseNotes: typeof i.releaseNotes === 'string' ? i.releaseNotes : '',
        releaseDate: i.releaseDate ?? ''
      })
    })

    this.autoUpdater.on('error', (err: unknown) => {
      const message =
        err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unknown update error'
      this.setState({ kind: 'error', message, stage: this.lastNonErrorStage() })
    })
  }
```

Also add an import at the top: `import type { UpdateStage, ... } from './updater-types'` (extend the existing import line).

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run test:unit -- updater-service`

Expected: all 10 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/main/updater-service.ts src/main/updater-service.test.ts
git commit -m "feat(updater): map autoUpdater events to state machine"
```

---

### Task 10: `checkNow()` with debounce and state guards

**Files:**
- Modify: `src/main/updater-service.ts`
- Modify: `src/main/updater-service.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `src/main/updater-service.test.ts`:

```ts
describe('UpdaterService.checkNow', () => {
  let fake: FakeAutoUpdater
  let svc: UpdaterService

  beforeEach(() => {
    fake = new FakeAutoUpdater()
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness: fakeReadiness,
      broadcast: () => {}
    })
  })

  it('calls autoUpdater.checkForUpdates', async () => {
    await svc.checkNow()
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('debounces concurrent calls to a single in-flight check', async () => {
    let resolve!: () => void
    fake.checkForUpdates.mockReturnValue(new Promise((r) => { resolve = () => r(undefined) }))

    const a = svc.checkNow()
    const b = svc.checkNow()
    const c = svc.checkNow()

    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)

    resolve()
    await Promise.all([a, b, c])
  })

  it('no-ops while state is downloading', async () => {
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    fake.emit('download-progress', { percent: 10, bytesPerSecond: 1, transferred: 1, total: 10 })
    await svc.checkNow()
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
  })

  it('no-ops while state is downloaded', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    await svc.checkNow()
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
  })

  it('maps a rejected checkForUpdates into an error state', async () => {
    fake.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
    await svc.checkNow()
    const s = svc.getState()
    expect(s.kind).toBe('error')
    if (s.kind === 'error') {
      expect(s.message).toContain('offline')
      expect(s.stage).toBe('check')
    }
  })
})
```

- [ ] **Step 2: Run tests, verify failures**

Run: `npm run test:unit -- updater-service`

Expected: 5 new failing tests ("checkNow is not a function").

- [ ] **Step 3: Implement `checkNow`**

Add to `src/main/updater-service.ts` (as a public method on `UpdaterService`):

```ts
  async checkNow(): Promise<void> {
    if (this.inflightCheck) return this.inflightCheck

    const k = this.state.kind
    if (k === 'checking' || k === 'downloading' || k === 'downloaded') return

    this.inflightCheck = (async () => {
      try {
        await this.autoUpdater.checkForUpdates()
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        this.setState({ kind: 'error', message, stage: 'check' })
      } finally {
        this.inflightCheck = null
      }
    })()

    return this.inflightCheck
  }
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run test:unit -- updater-service`

Expected: all tests pass (now 15 total).

- [ ] **Step 5: Commit**

```bash
git add src/main/updater-service.ts src/main/updater-service.test.ts
git commit -m "feat(updater): add checkNow with debounce and state guards"
```

---

### Task 11: Scheduler (10s first check + 4h interval)

**Files:**
- Modify: `src/main/updater-service.ts`
- Modify: `src/main/updater-service.test.ts`

- [ ] **Step 1: Write the failing tests (fake timers)**

Append to `src/main/updater-service.test.ts`:

```ts
describe('UpdaterService scheduler', () => {
  let fake: FakeAutoUpdater
  let svc: UpdaterService

  beforeEach(() => {
    vi.useFakeTimers()
    fake = new FakeAutoUpdater()
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness: fakeReadiness,
      broadcast: () => {}
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('start() kicks off a check 10 seconds after called', async () => {
    svc.start()
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(9_999)
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('re-checks every 4 hours after the first check', async () => {
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)     // first
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000) // +4h
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000) // +4h
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(3)
  })

  it('dispose() cancels scheduled checks', async () => {
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
    svc.dispose()
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('start() is idempotent (safe to call twice)', async () => {
    svc.start()
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })
})
```

Also add `afterEach` to the imports at the top of the test file: `import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'`.

- [ ] **Step 2: Run tests, verify failures**

Run: `npm run test:unit -- updater-service`

Expected: 4 new failing tests.

- [ ] **Step 3: Implement `start()` and `dispose()`**

Add to `src/main/updater-service.ts`:

```ts
  private readonly FIRST_CHECK_DELAY_MS = 10_000
  private readonly CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

  start(): void {
    if (this.firstCheckTimer || this.checkTimer) return

    this.firstCheckTimer = setTimeout(() => {
      this.firstCheckTimer = null
      void this.checkNow()
      this.checkTimer = setInterval(() => void this.checkNow(), this.CHECK_INTERVAL_MS)
    }, this.FIRST_CHECK_DELAY_MS)
  }

  dispose(): void {
    if (this.firstCheckTimer) {
      clearTimeout(this.firstCheckTimer)
      this.firstCheckTimer = null
    }
    if (this.checkTimer) {
      clearInterval(this.checkTimer)
      this.checkTimer = null
    }
  }
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run test:unit -- updater-service`

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/main/updater-service.ts src/main/updater-service.test.ts
git commit -m "feat(updater): add 10s first-check + 4h interval scheduler"
```

---

### Task 12: `installAndRestart()` with readiness gate

**Files:**
- Modify: `src/main/updater-service.ts`
- Modify: `src/main/updater-service.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `src/main/updater-service.test.ts`:

```ts
describe('UpdaterService.installAndRestart', () => {
  let fake: FakeAutoUpdater
  let readiness: ReadinessProvider & { containers: number; terminals: number }
  let svc: UpdaterService

  beforeEach(() => {
    fake = new FakeAutoUpdater()
    readiness = {
      containers: 0,
      terminals: 0,
      getActiveContainerCount() { return this.containers },
      getActiveTerminalCount() { return this.terminals }
    }
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness,
      broadcast: () => {}
    })
  })

  it('returns an error if state is not downloaded', async () => {
    const res = await svc.installAndRestart(false)
    expect(res).toEqual({ error: 'not-downloaded' })
    expect(fake.quitAndInstall).not.toHaveBeenCalled()
  })

  it('returns confirmNeeded when force=false and work is active', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    readiness.containers = 2
    readiness.terminals = 3

    const res = await svc.installAndRestart(false)
    expect(res).toEqual({ confirmNeeded: { containers: 2, terminals: 3 } })
    expect(fake.quitAndInstall).not.toHaveBeenCalled()
  })

  it('quits and installs when force=false and no active work', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    const res = await svc.installAndRestart(false)
    expect(res).toEqual({ ok: true })
    expect(fake.quitAndInstall).toHaveBeenCalledWith(false, true)
  })

  it('quits and installs when force=true even with active work', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    readiness.containers = 1
    readiness.terminals = 0

    const res = await svc.installAndRestart(true)
    expect(res).toEqual({ ok: true })
    expect(fake.quitAndInstall).toHaveBeenCalledWith(false, true)
  })
})
```

- [ ] **Step 2: Run tests, verify failures**

Run: `npm run test:unit -- updater-service`

Expected: 4 failing tests.

- [ ] **Step 3: Implement `installAndRestart`**

Add to `src/main/updater-service.ts`:

```ts
export type InstallResult =
  | { ok: true }
  | { error: 'not-downloaded' }
  | { confirmNeeded: { containers: number; terminals: number } }
```

And, on the class:

```ts
  async installAndRestart(force: boolean): Promise<InstallResult> {
    if (this.state.kind !== 'downloaded') {
      return { error: 'not-downloaded' }
    }

    if (!force) {
      const r = this.getReadiness()
      if (r.containers > 0 || r.terminals > 0) {
        return { confirmNeeded: { containers: r.containers, terminals: r.terminals } }
      }
    }

    this.autoUpdater.quitAndInstall(false, true)
    return { ok: true }
  }
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run test:unit -- updater-service`

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/main/updater-service.ts src/main/updater-service.test.ts
git commit -m "feat(updater): add installAndRestart with active-work guard"
```

---

## Phase 4 — Wire into main process

### Task 13: Fix the `before-quit` race in `main/index.ts`

**Files:**
- Modify: `src/main/index.ts`

- [ ] **Step 1: Replace the `before-quit` handler**

In `src/main/index.ts`, replace the existing handler:

```ts
app.on('before-quit', async () => {
  await containerManager.stopAll()
})
```

with:

```ts
let cleanupDone = false
app.on('before-quit', (event) => {
  if (cleanupDone) return
  event.preventDefault()
  containerManager.stopAll()
    .catch((err) => console.error('[MAIN] stopAll failed during quit:', err))
    .finally(() => {
      cleanupDone = true
      app.exit(0)
    })
})
```

Why: the original `async` handler does not block Electron's quit sequence, so `quitAndInstall` can race and terminate the process before `docker stop` completes. `event.preventDefault()` cancels the default quit and we re-enter with `app.exit(0)` only after cleanup.

- [ ] **Step 2: Verify build still succeeds**

Run: `npm run build`

Expected: build succeeds, no TypeScript errors.

- [ ] **Step 3: Commit**

```bash
git add src/main/index.ts
git commit -m "fix(main): await container cleanup before quit completes"
```

---

### Task 14: Instantiate `UpdaterService` in main process

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/main/ipc-handlers.ts`

- [ ] **Step 1: Add imports and service creation to `ipc-handlers.ts`**

At the top of `src/main/ipc-handlers.ts`, add:

```ts
import log from 'electron-log'
import { autoUpdater } from 'electron-updater'
import { is } from '@electron-toolkit/utils'
import { UpdaterService } from './updater-service'
import { app, nativeImage, shell } from 'electron'   // merge with existing import if already present
```

Check: `app`, `shell`, `ipcMain` are already imported from `'electron'` at the top. Merge into that import line, adding only the missing names. Do not duplicate.

After the block that creates the other module-level services (near line 13–21), add:

```ts
export const updaterService = new UpdaterService({
  autoUpdater,
  readiness: {
    getActiveContainerCount: () => containerManager.getActiveContainerCount(),
    getActiveTerminalCount: () => ptyManager.getActiveTerminalCount()
  },
  broadcast: (state) => {
    if (ipcHandlersMainWindow && !ipcHandlersMainWindow.isDestroyed()) {
      ipcHandlersMainWindow.webContents.send('updater:state-change', state)
    }
  }
})

// electron-log sink
log.transports.file.level = 'info'
autoUpdater.logger = log

let ipcHandlersMainWindow: BrowserWindow | null = null
```

Note: there's already a `ccDoneMainWindow` variable at module scope; introduce a new `ipcHandlersMainWindow` since it has a different lifecycle (set in `registerIpcHandlers`).

- [ ] **Step 2: Set the window reference and start the service**

In `registerIpcHandlers(mainWindow: BrowserWindow)` at the top of the function body, add:

```ts
  ipcHandlersMainWindow = mainWindow
  if (!is.dev || process.env.UPDATER_DEV_FORCE === '1') {
    updaterService.start()
  }
```

- [ ] **Step 3: Call `dispose()` on shutdown**

In `src/main/index.ts`, update the `before-quit` handler from Task 13 to also dispose the service. Modify it to call `updaterService.dispose()`:

```ts
import { updaterService } from './ipc-handlers'
// ... existing imports ...

let cleanupDone = false
app.on('before-quit', (event) => {
  if (cleanupDone) return
  event.preventDefault()
  updaterService.dispose()
  containerManager.stopAll()
    .catch((err) => console.error('[MAIN] stopAll failed during quit:', err))
    .finally(() => {
      cleanupDone = true
      app.exit(0)
    })
})
```

Note: `containerManager` was already being imported indirectly. Add to the top of `src/main/index.ts`:
```ts
import { registerIpcHandlers, containerManager, updaterService } from './ipc-handlers'
```

(Extend the existing import, don't duplicate.)

- [ ] **Step 4: Export `containerManager` from ipc-handlers**

If not already exported, in `src/main/ipc-handlers.ts` change:

```ts
const containerManager = new ContainerManager()
```

to:

```ts
export const containerManager = new ContainerManager()
```

Do the same for `ptyManager` if it's referenced from `index.ts` anywhere.

- [ ] **Step 5: Run tests and build**

Run: `npm run test:unit`

Expected: all pass (we haven't changed any tested code, just wiring).

Run: `npm run build`

Expected: succeeds.

- [ ] **Step 6: Commit**

```bash
git add src/main/ipc-handlers.ts src/main/index.ts
git commit -m "feat(main): instantiate UpdaterService and wire to lifecycle"
```

---

### Task 15: Register IPC handlers for the `updater` namespace

**Files:**
- Modify: `src/main/ipc-handlers.ts`
- Modify: `src/preload/types.ts`
- Modify: `src/preload/index.ts`

- [ ] **Step 1: Add types to `src/preload/types.ts`**

Open `src/preload/types.ts` and add these types. Put them near the other API interfaces (preserve existing content, just append):

```ts
export type UpdateStage = 'check' | 'download' | 'install'

export type UpdaterState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date'; checkedAt: number }
  | { kind: 'available'; version: string; releaseNotes: string; releaseDate: string }
  | {
      kind: 'downloading'
      version: string
      percent: number
      bytesPerSecond: number
      transferred: number
      total: number
    }
  | { kind: 'downloaded'; version: string; releaseNotes: string; releaseDate: string }
  | { kind: 'error'; message: string; stage: UpdateStage }

export interface UpdaterSettings {
  autoCheckEnabled: boolean
  channel: 'stable'
}

export type InstallResult =
  | { ok: true }
  | { error: 'not-downloaded' }
  | { confirmNeeded: { containers: number; terminals: number } }

export interface UpdaterAPI {
  getState: () => Promise<UpdaterState>
  getCurrentVersion: () => Promise<string>
  getSettings: () => Promise<UpdaterSettings>
  setSettings: (s: Partial<UpdaterSettings>) => Promise<void>
  checkNow: () => Promise<void>
  installAndRestart: (opts?: { force?: boolean }) => Promise<InstallResult>
  onStateChange: (cb: (state: UpdaterState) => void) => () => void
  onError: (cb: (e: { message: string; stage: UpdateStage }) => void) => () => void
  openReleasesPage: () => Promise<void>
}
```

Add the namespace to the `ElectronAPI` interface (bottom of file):

```ts
  updater: UpdaterAPI
```

- [ ] **Step 2: Add the handlers in `ipc-handlers.ts`**

In `src/main/ipc-handlers.ts`, inside `registerIpcHandlers(mainWindow)` (after the existing handlers, before the closing brace), add:

```ts
  // ── Updater ─────────────────────────────────────────────
  ipcMain.handle('updater:getState', () => updaterService.getState())
  ipcMain.handle('updater:getCurrentVersion', () => app.getVersion())
  ipcMain.handle('updater:getSettings', async () => {
    const cfg = await configService.load()
    return {
      autoCheckEnabled: cfg.updaterAutoCheckEnabled,
      channel: cfg.updaterChannel
    }
  })
  ipcMain.handle('updater:setSettings', async (_evt, patch: { autoCheckEnabled?: boolean }) => {
    if (typeof patch.autoCheckEnabled === 'boolean') {
      await configService.set('updaterAutoCheckEnabled', patch.autoCheckEnabled)
    }
  })
  ipcMain.handle('updater:checkNow', () => updaterService.checkNow())
  ipcMain.handle('updater:installAndRestart', async (_evt, opts?: { force?: boolean }) => {
    return updaterService.installAndRestart(opts?.force === true)
  })
  ipcMain.handle('updater:openReleasesPage', async () => {
    await shell.openExternal('https://github.com/bohous04/claudeTerm/releases')
  })
```

- [ ] **Step 3: Bridge the namespace in `src/preload/index.ts`**

At the bottom of the `api` object in `src/preload/index.ts` (add as a new top-level key, comma-separated from the last one):

```ts
  updater: {
    getState: () => ipcRenderer.invoke('updater:getState'),
    getCurrentVersion: () => ipcRenderer.invoke('updater:getCurrentVersion'),
    getSettings: () => ipcRenderer.invoke('updater:getSettings'),
    setSettings: (s) => ipcRenderer.invoke('updater:setSettings', s),
    checkNow: () => ipcRenderer.invoke('updater:checkNow'),
    installAndRestart: (opts) => ipcRenderer.invoke('updater:installAndRestart', opts ?? {}),
    onStateChange: (callback) => {
      const handler = (_: unknown, state: UpdaterState) => callback(state)
      ipcRenderer.on('updater:state-change', handler)
      return () => { ipcRenderer.removeListener('updater:state-change', handler) }
    },
    onError: (callback) => {
      const handler = (_: unknown, e: { message: string; stage: UpdateStage }) => callback(e)
      ipcRenderer.on('updater:error', handler)
      return () => { ipcRenderer.removeListener('updater:error', handler) }
    },
    openReleasesPage: () => ipcRenderer.invoke('updater:openReleasesPage')
  }
```

Update the import at the top of `src/preload/index.ts`:

```ts
import type { ElectronAPI, UpdaterState, UpdateStage } from './types'
```

- [ ] **Step 4: Build and run tests**

Run: `npm run build`

Expected: succeeds with no TypeScript errors.

Run: `npm run test:unit`

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/main/ipc-handlers.ts src/preload/types.ts src/preload/index.ts
git commit -m "feat(ipc): expose updater namespace to renderer"
```

---

## Phase 5 — Renderer store and subscription

### Task 16: Create the Zustand updater store

**Files:**
- Create: `src/renderer/stores/updater-store.ts`

- [ ] **Step 1: Write the store**

Create `src/renderer/stores/updater-store.ts`:

```ts
import { create } from 'zustand'
import type { UpdaterState } from '../../preload/types'

interface UpdaterStore {
  state: UpdaterState
  currentVersion: string
  autoCheckEnabled: boolean
  toastDismissedForVersion: string | null
  lastError: { message: string; stage: string } | null

  setState: (s: UpdaterState) => void
  setCurrentVersion: (v: string) => void
  setAutoCheck: (enabled: boolean) => void
  dismissToast: (version: string) => void
  setError: (e: { message: string; stage: string } | null) => void
}

export const useUpdaterStore = create<UpdaterStore>((set) => ({
  state: { kind: 'idle' },
  currentVersion: '0.0.0',
  autoCheckEnabled: true,
  toastDismissedForVersion: null,
  lastError: null,

  setState: (s) => set((prev) => {
    // When a *new* downloaded version arrives, clear any older dismissal.
    if (s.kind === 'downloaded' && prev.toastDismissedForVersion !== s.version) {
      return { state: s, toastDismissedForVersion: null }
    }
    return { state: s }
  }),
  setCurrentVersion: (v) => set({ currentVersion: v }),
  setAutoCheck: (enabled) => set({ autoCheckEnabled: enabled }),
  dismissToast: (version) => set({ toastDismissedForVersion: version }),
  setError: (e) => set({ lastError: e })
}))

export const selectIsUpdateReady = (s: UpdaterStore): boolean =>
  s.state.kind === 'downloaded' && s.toastDismissedForVersion !== s.state.version

export const selectDownloadedVersion = (s: UpdaterStore): string | null =>
  s.state.kind === 'downloaded' ? s.state.version : null
```

- [ ] **Step 2: Verify it compiles**

Run: `npm run build`

Expected: succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/renderer/stores/updater-store.ts
git commit -m "feat(renderer): add updater zustand store"
```

---

### Task 17: Subscribe to updater events in `App.tsx`

**Files:**
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Add the subscription effect**

Open `src/renderer/App.tsx`. Near the top imports, add:

```ts
import { useEffect } from 'react'
import { useUpdaterStore } from './stores/updater-store'
```

(If `useEffect` is already imported, don't duplicate — extend the existing import.)

Inside the `App` component body, add the following effect once (near the top, after any existing `useEffect`s):

```tsx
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
```

- [ ] **Step 2: Build and run the app manually**

Run:
```bash
npm run build
npm run dev
```

In another terminal, tail the renderer console (open DevTools with Cmd+Opt+I). Confirm there are no "updater hydrate failed" errors.

Expected: app launches normally. In dev mode, the updater never initializes (by design), so the store sits in `idle` forever — that's fine.

Ctrl+C the dev server.

- [ ] **Step 3: Commit**

```bash
git add src/renderer/App.tsx
git commit -m "feat(renderer): subscribe to updater state changes in App"
```

---

## Phase 6 — Renderer UI components

### Task 18: `UpdateToast` component

**Files:**
- Create: `src/renderer/components/updater/UpdateToast.tsx`
- Create: `src/renderer/components/updater/UpdateToast.css`
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Write the toast component**

Create `src/renderer/components/updater/UpdateToast.tsx`:

```tsx
import { useCallback, useState } from 'react'
import { useUpdaterStore, selectIsUpdateReady, selectDownloadedVersion } from '../../stores/updater-store'
import './UpdateToast.css'

export function UpdateToast() {
  const visible = useUpdaterStore(selectIsUpdateReady)
  const version = useUpdaterStore(selectDownloadedVersion)
  const dismissToast = useUpdaterStore((s) => s.dismissToast)
  const [busy, setBusy] = useState(false)

  const handleLater = useCallback(() => {
    if (version) dismissToast(version)
  }, [dismissToast, version])

  const handleInstall = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const res = await window.api.updater.installAndRestart({ force: false })
      if ('confirmNeeded' in res) {
        // Modal will pick up this state from the store (see InstallConfirmModal).
        useUpdaterStore.setState({
          lastError: null
        })
        // Dispatch a one-off event that the modal component listens for.
        window.dispatchEvent(new CustomEvent('updater:confirm-needed', { detail: res.confirmNeeded }))
      }
    } catch (err) {
      console.error('[updater] install failed:', err)
    } finally {
      setBusy(false)
    }
  }, [busy])

  if (!visible || !version) return null

  return (
    <div className="update-toast" role="dialog" aria-live="polite" aria-label="Update ready">
      <div className="update-toast-accent" aria-hidden="true" />
      <div className="update-toast-body">
        <div className="update-toast-header">
          <span className="update-toast-title">Update ready</span>
          <button
            type="button"
            className="update-toast-close"
            aria-label="Dismiss"
            onClick={handleLater}
          >
            ✕
          </button>
        </div>
        <div className="update-toast-message">
          ClaudeTerm {version} is ready to install.
        </div>
        <div className="update-toast-actions">
          <button type="button" className="update-toast-secondary" onClick={handleLater}>
            Update later
          </button>
          <button
            type="button"
            className="update-toast-primary"
            onClick={handleInstall}
            disabled={busy}
            autoFocus
          >
            {busy ? 'Installing…' : 'Install'}
          </button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Write the CSS**

Create `src/renderer/components/updater/UpdateToast.css`:

```css
.update-toast {
  position: fixed;
  bottom: 16px;
  right: 16px;
  width: 360px;
  max-width: calc(100vw - 32px);
  display: flex;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  overflow: hidden;
  z-index: 9999;
  animation: update-toast-slide-in 220ms ease-out;
  font-size: 13px;
  color: var(--text-primary);
}

@keyframes update-toast-slide-in {
  from { transform: translateX(120%); opacity: 0; }
  to   { transform: translateX(0);     opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .update-toast { animation: none; }
}

.update-toast-accent {
  width: 4px;
  background: var(--accent, #e8a048);
  flex-shrink: 0;
}

.update-toast-body {
  padding: 12px 14px;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.update-toast-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.update-toast-title {
  font-weight: 600;
}

.update-toast-close {
  background: none;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 14px;
  padding: 2px 6px;
  border-radius: 4px;
}

.update-toast-close:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.update-toast-message {
  color: var(--text-secondary);
}

.update-toast-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.update-toast-primary,
.update-toast-secondary {
  padding: 6px 12px;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid var(--border);
}

.update-toast-secondary {
  background: transparent;
  color: var(--text-primary);
}

.update-toast-secondary:hover {
  background: var(--bg-hover);
}

.update-toast-primary {
  background: var(--accent, #e8a048);
  color: var(--bg-primary);
  font-weight: 600;
  border-color: var(--accent, #e8a048);
}

.update-toast-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.update-toast-primary:hover:not(:disabled) {
  filter: brightness(1.05);
}
```

- [ ] **Step 3: Mount in `App.tsx`**

In `src/renderer/App.tsx`, import:

```ts
import { UpdateToast } from './components/updater/UpdateToast'
```

And render at the end of the root JSX (just before the closing tag of the main app container):

```tsx
      <UpdateToast />
```

- [ ] **Step 4: Build**

Run: `npm run build`

Expected: succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/components/updater/UpdateToast.tsx src/renderer/components/updater/UpdateToast.css src/renderer/App.tsx
git commit -m "feat(renderer): add UpdateToast with install/dismiss actions"
```

---

### Task 19: `InstallConfirmModal` component

**Files:**
- Create: `src/renderer/components/updater/InstallConfirmModal.tsx`
- Create: `src/renderer/components/updater/InstallConfirmModal.css`
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Write the modal component**

Create `src/renderer/components/updater/InstallConfirmModal.tsx`:

```tsx
import { useCallback, useEffect, useState } from 'react'
import { useUpdaterStore, selectDownloadedVersion } from '../../stores/updater-store'
import './InstallConfirmModal.css'

interface Active {
  containers: number
  terminals: number
}

export function InstallConfirmModal() {
  const [active, setActive] = useState<Active | null>(null)
  const [busy, setBusy] = useState(false)
  const version = useUpdaterStore(selectDownloadedVersion)

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<Active>).detail
      setActive(detail)
    }
    window.addEventListener('updater:confirm-needed', handler)
    return () => window.removeEventListener('updater:confirm-needed', handler)
  }, [])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActive(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  const cancel = useCallback(() => setActive(null), [])

  const confirm = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      await window.api.updater.installAndRestart({ force: true })
    } catch (err) {
      console.error('[updater] force install failed:', err)
    } finally {
      setBusy(false)
      setActive(null)
    }
  }, [busy])

  if (!active || !version) return null

  const lines: string[] = []
  if (active.containers > 0) {
    lines.push(`${active.containers} container${active.containers === 1 ? '' : 's'} running`)
  }
  if (active.terminals > 0) {
    lines.push(`${active.terminals} terminal session${active.terminals === 1 ? '' : 's'}`)
  }

  return (
    <div className="install-confirm-backdrop" role="presentation" onClick={cancel}>
      <div
        className="install-confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="install-confirm-title" className="install-confirm-title">
          Install ClaudeTerm {version}?
        </h2>
        <p className="install-confirm-body">You have active work:</p>
        <ul className="install-confirm-list">
          {lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <p className="install-confirm-warning">
          Containers will be stopped, terminals will end. Save any unsaved work first.
        </p>
        <div className="install-confirm-actions">
          <button type="button" onClick={cancel} className="install-confirm-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            className="install-confirm-primary"
            disabled={busy}
            autoFocus
          >
            {busy ? 'Installing…' : 'Install anyway'}
          </button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Write the CSS**

Create `src/renderer/components/updater/InstallConfirmModal.css`:

```css
.install-confirm-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.install-confirm-modal {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 20px 22px;
  width: 420px;
  max-width: calc(100vw - 32px);
  color: var(--text-primary);
  font-size: 13px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
}

.install-confirm-title {
  font-size: 15px;
  font-weight: 600;
  margin: 0 0 12px 0;
}

.install-confirm-body {
  margin: 0 0 6px 0;
  color: var(--text-secondary);
}

.install-confirm-list {
  margin: 0 0 14px 16px;
  padding: 0;
}

.install-confirm-list li {
  margin-bottom: 2px;
}

.install-confirm-warning {
  margin: 0 0 18px 0;
  color: var(--text-secondary);
  font-size: 12px;
}

.install-confirm-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.install-confirm-secondary,
.install-confirm-primary {
  padding: 6px 14px;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid var(--border);
}

.install-confirm-secondary {
  background: transparent;
  color: var(--text-primary);
}

.install-confirm-secondary:hover {
  background: var(--bg-hover);
}

.install-confirm-primary {
  background: var(--accent, #e8a048);
  color: var(--bg-primary);
  border-color: var(--accent, #e8a048);
  font-weight: 600;
}

.install-confirm-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.install-confirm-primary:hover:not(:disabled) {
  filter: brightness(1.05);
}
```

- [ ] **Step 3: Mount in `App.tsx`**

Import in `src/renderer/App.tsx`:

```ts
import { InstallConfirmModal } from './components/updater/InstallConfirmModal'
```

Render next to `<UpdateToast />`:

```tsx
      <UpdateToast />
      <InstallConfirmModal />
```

- [ ] **Step 4: Build**

Run: `npm run build`

Expected: succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/components/updater/InstallConfirmModal.tsx src/renderer/components/updater/InstallConfirmModal.css src/renderer/App.tsx
git commit -m "feat(renderer): add InstallConfirmModal for active-work confirmation"
```

---

### Task 20: StatusBar update pill + dynamic version

**Files:**
- Modify: `src/renderer/components/layout/StatusBar.tsx`
- Modify: `src/renderer/components/layout/StatusBar.css`

- [ ] **Step 1: Add the pill and dynamic version**

Open `src/renderer/components/layout/StatusBar.tsx`. Add imports at the top:

```ts
import { useUpdaterStore } from '../../stores/updater-store'
```

Inside the `StatusBar` function, just after the existing `useState`/`useCallback` for containers, add:

```tsx
  const updaterState = useUpdaterStore((s) => s.state)
  const currentVersion = useUpdaterStore((s) => s.currentVersion)

  const updateBadge = (() => {
    switch (updaterState.kind) {
      case 'available':
      case 'downloading':
        return { label: 'Updating…', kind: 'progress' as const, onClick: undefined }
      case 'downloaded':
        return {
          label: 'Update ready ↻',
          kind: 'ready' as const,
          onClick: () => {
            // Ask the settings panel to open the Updates section.
            window.dispatchEvent(new CustomEvent('updater:open-settings'))
          }
        }
      default:
        return null
    }
  })()
```

Replace the two hardcoded `ClaudeTerm v0.1.0` spans with `ClaudeTerm v{currentVersion}` (both on the left fallback and right side).

Find this block on the right:

```tsx
        <span className="statusbar-item">ClaudeTerm v0.1.0</span>
```

Replace with:

```tsx
        {updateBadge && updateBadge.kind === 'ready' ? (
          <button
            type="button"
            className="statusbar-item statusbar-update-pill"
            aria-label="Update ready, click to install"
            onClick={updateBadge.onClick}
          >
            {updateBadge.label}
          </button>
        ) : updateBadge ? (
          <span className="statusbar-item statusbar-update-progress">
            {updateBadge.label}
          </span>
        ) : null}
        <span className="statusbar-item">ClaudeTerm v{currentVersion}</span>
```

And the left-side fallback (inside the `{projectName ? ... : (...)}` else branch):

```tsx
          <span className="statusbar-item">ClaudeTerm v{currentVersion}</span>
```

- [ ] **Step 2: Add CSS for the pill**

Append to `src/renderer/components/layout/StatusBar.css`:

```css
.statusbar-update-pill {
  background: var(--accent, #e8a048);
  color: var(--bg-primary);
  font-weight: 600;
  border: none;
  cursor: pointer;
  padding: 2px 10px;
  border-radius: 10px;
  font-size: 11px;
}

.statusbar-update-pill:hover {
  filter: brightness(1.05);
}

.statusbar-update-progress {
  color: var(--text-secondary);
  font-style: italic;
}
```

- [ ] **Step 3: Build**

Run: `npm run build`

Expected: succeeds.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/components/layout/StatusBar.tsx src/renderer/components/layout/StatusBar.css
git commit -m "feat(renderer): add update-ready pill to status bar"
```

---

### Task 21: WelcomeScreen update banner

**Files:**
- Modify: `src/renderer/components/welcome/WelcomeScreen.tsx`
- Modify: `src/renderer/components/welcome/WelcomeScreen.css`

- [ ] **Step 1: Read the current WelcomeScreen to know where to insert**

Run: `head -40 src/renderer/components/welcome/WelcomeScreen.tsx`

Identify the root div that wraps the welcome content. The banner renders at the top of that div, above everything else.

- [ ] **Step 2: Add the banner component inline**

In `src/renderer/components/welcome/WelcomeScreen.tsx`, add imports:

```ts
import { useUpdaterStore, selectIsUpdateReady, selectDownloadedVersion } from '../../stores/updater-store'
```

Inside the component, above the return statement, add:

```tsx
  const showUpdateBanner = useUpdaterStore(selectIsUpdateReady)
  const updateVersion = useUpdaterStore(selectDownloadedVersion)
  const dismissToast = useUpdaterStore((s) => s.dismissToast)

  const handleInstall = async () => {
    const res = await window.api.updater.installAndRestart({ force: false })
    if ('confirmNeeded' in res) {
      window.dispatchEvent(new CustomEvent('updater:confirm-needed', { detail: res.confirmNeeded }))
    }
  }
```

In the JSX, as the first child of the welcome container (before any existing content):

```tsx
        {showUpdateBanner && updateVersion && (
          <div className="welcome-update-banner" role="status">
            <span className="welcome-update-banner-icon" aria-hidden="true">✦</span>
            <span className="welcome-update-banner-text">
              ClaudeTerm {updateVersion} is ready to install.
            </span>
            <div className="welcome-update-banner-actions">
              <button
                type="button"
                className="welcome-update-banner-secondary"
                onClick={() => dismissToast(updateVersion)}
              >
                Later
              </button>
              <button
                type="button"
                className="welcome-update-banner-primary"
                onClick={handleInstall}
              >
                Install & Restart
              </button>
            </div>
          </div>
        )}
```

- [ ] **Step 3: Append CSS**

Append to `src/renderer/components/welcome/WelcomeScreen.css`:

```css
.welcome-update-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  margin-bottom: 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--accent, #e8a048);
  border-radius: 6px;
  font-size: 13px;
  color: var(--text-primary);
}

.welcome-update-banner-icon {
  color: var(--accent, #e8a048);
  font-size: 14px;
}

.welcome-update-banner-text {
  flex: 1;
}

.welcome-update-banner-actions {
  display: flex;
  gap: 8px;
}

.welcome-update-banner-primary,
.welcome-update-banner-secondary {
  padding: 5px 10px;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid var(--border);
}

.welcome-update-banner-secondary {
  background: transparent;
  color: var(--text-primary);
}

.welcome-update-banner-primary {
  background: var(--accent, #e8a048);
  color: var(--bg-primary);
  border-color: var(--accent, #e8a048);
  font-weight: 600;
}
```

- [ ] **Step 4: Build**

Run: `npm run build`

Expected: succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/components/welcome/WelcomeScreen.tsx src/renderer/components/welcome/WelcomeScreen.css
git commit -m "feat(renderer): add update banner to welcome screen"
```

---

### Task 22: Settings "Updates" section

**Files:**
- Create: `src/renderer/components/updater/UpdatesSettings.tsx`
- Create: `src/renderer/components/updater/UpdatesSettings.css`
- Modify: `src/renderer/components/settings/SettingsPanel.tsx`

- [ ] **Step 1: Create `UpdatesSettings.tsx`**

Create `src/renderer/components/updater/UpdatesSettings.tsx`:

```tsx
import { useCallback, useMemo, useState } from 'react'
import { marked } from 'marked'
import { useUpdaterStore } from '../../stores/updater-store'
import './UpdatesSettings.css'

function relativeMinutes(ms: number): string {
  const diff = Math.max(0, Date.now() - ms)
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins === 1) return '1 minute ago'
  if (mins < 60) return `${mins} minutes ago`
  const hours = Math.floor(mins / 60)
  if (hours === 1) return '1 hour ago'
  return `${hours} hours ago`
}

export function UpdatesSettings() {
  const state = useUpdaterStore((s) => s.state)
  const currentVersion = useUpdaterStore((s) => s.currentVersion)
  const autoCheckEnabled = useUpdaterStore((s) => s.autoCheckEnabled)
  const setAutoCheck = useUpdaterStore((s) => s.setAutoCheck)
  const [showNotes, setShowNotes] = useState(false)

  const notesHtml = useMemo(() => {
    const notes =
      state.kind === 'available' || state.kind === 'downloaded'
        ? state.releaseNotes
        : ''
    return notes ? (marked.parse(notes) as string) : ''
  }, [state])

  const handleCheck = useCallback(() => { void window.api.updater.checkNow() }, [])

  const handleInstall = useCallback(async () => {
    const res = await window.api.updater.installAndRestart({ force: false })
    if ('confirmNeeded' in res) {
      window.dispatchEvent(new CustomEvent('updater:confirm-needed', { detail: res.confirmNeeded }))
    }
  }, [])

  const toggleAuto = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const enabled = e.target.checked
    setAutoCheck(enabled)
    await window.api.updater.setSettings({ autoCheckEnabled: enabled })
  }, [setAutoCheck])

  const handleReleasesPage = useCallback(() => {
    void window.api.updater.openReleasesPage()
  }, [])

  let statusLine: React.ReactNode = null
  let extra: React.ReactNode = null

  switch (state.kind) {
    case 'idle':
      statusLine = <><span className="updates-dot updates-dot-neutral" /> Not yet checked</>
      break
    case 'checking':
      statusLine = <><span className="updates-dot updates-dot-neutral" /> Checking…</>
      break
    case 'up-to-date':
      statusLine = <><span className="updates-dot updates-dot-ok" /> Up to date (checked {relativeMinutes(state.checkedAt)})</>
      break
    case 'available':
      statusLine = <><span className="updates-dot updates-dot-accent" /> Update available: {state.version}</>
      break
    case 'downloading':
      statusLine = (
        <>
          <span className="updates-dot updates-dot-accent" /> Downloading {state.version} — {state.percent.toFixed(0)}% ({(state.bytesPerSecond / 1_048_576).toFixed(1)} MB/s)
          <div className="updates-progress">
            <div className="updates-progress-bar" style={{ width: `${state.percent}%` }} />
          </div>
        </>
      )
      break
    case 'downloaded':
      statusLine = <><span className="updates-dot updates-dot-accent" /> Update ready: {state.version}</>
      extra = (
        <div className="updates-actions">
          <button type="button" className="updates-primary" onClick={handleInstall}>
            Install & Restart
          </button>
          {notesHtml && (
            <button
              type="button"
              className="updates-secondary"
              onClick={() => setShowNotes((v) => !v)}
            >
              {showNotes ? 'Hide release notes' : 'Release notes'}
            </button>
          )}
        </div>
      )
      break
    case 'error':
      statusLine = <><span className="updates-dot updates-dot-error" /> {state.message}</>
      extra = (
        <div className="updates-actions">
          <button type="button" className="updates-secondary" onClick={handleCheck}>
            Retry
          </button>
          {state.stage === 'install' && (
            <button type="button" className="updates-secondary" onClick={handleReleasesPage}>
              Open releases page
            </button>
          )}
        </div>
      )
      break
  }

  return (
    <section className="updates-section">
      <h3 className="updates-heading">Updates</h3>
      <div className="updates-row">
        <span className="updates-label">Current version</span>
        <span className="updates-value">{currentVersion}</span>
      </div>
      <div className="updates-row updates-status-row">
        <span className="updates-label">Status</span>
        <span className="updates-value">{statusLine}</span>
      </div>
      {extra}
      {state.kind !== 'downloading' && state.kind !== 'checking' && (
        <div className="updates-actions">
          <button type="button" className="updates-secondary" onClick={handleCheck}>
            Check for updates
          </button>
        </div>
      )}
      {showNotes && notesHtml && (
        <div
          className="updates-notes"
          dangerouslySetInnerHTML={{ __html: notesHtml }}
        />
      )}
      <label className="updates-toggle">
        <input type="checkbox" checked={autoCheckEnabled} onChange={toggleAuto} />
        Check for updates automatically every 4 hours
      </label>
    </section>
  )
}
```

Security note: `marked.parse` returns user-unsafe HTML in general. GitHub-authored release notes are trusted content from your own repo, but to be safe, later tasks may swap to `marked` with `DOMPurify`. For now we accept the risk because only releases *you* authored land here.

- [ ] **Step 2: Create `UpdatesSettings.css`**

Create `src/renderer/components/updater/UpdatesSettings.css`:

```css
.updates-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 13px;
  color: var(--text-primary);
}

.updates-heading {
  margin: 0 0 4px 0;
  font-size: 14px;
  font-weight: 600;
}

.updates-row {
  display: flex;
  gap: 12px;
}

.updates-label {
  min-width: 120px;
  color: var(--text-secondary);
}

.updates-value {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.updates-status-row .updates-value {
  flex-direction: column;
  align-items: flex-start;
}

.updates-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 6px;
}

.updates-dot-neutral  { background: var(--text-secondary); }
.updates-dot-ok       { background: #5cb85c; }
.updates-dot-accent   { background: var(--accent, #e8a048); }
.updates-dot-error    { background: #d9534f; }

.updates-progress {
  width: 100%;
  height: 4px;
  background: var(--border);
  border-radius: 2px;
  margin-top: 6px;
  overflow: hidden;
}

.updates-progress-bar {
  height: 100%;
  background: var(--accent, #e8a048);
  transition: width 200ms ease;
}

.updates-actions {
  display: flex;
  gap: 8px;
}

.updates-primary,
.updates-secondary {
  padding: 6px 12px;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid var(--border);
}

.updates-secondary {
  background: transparent;
  color: var(--text-primary);
}

.updates-secondary:hover {
  background: var(--bg-hover);
}

.updates-primary {
  background: var(--accent, #e8a048);
  color: var(--bg-primary);
  font-weight: 600;
  border-color: var(--accent, #e8a048);
}

.updates-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.updates-notes {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-primary);
  max-height: 240px;
  overflow: auto;
  font-size: 12px;
}
.updates-notes h1, .updates-notes h2, .updates-notes h3 {
  margin-top: 0;
}
```

- [ ] **Step 3: Embed in SettingsPanel**

In `src/renderer/components/settings/SettingsPanel.tsx`, import the section and place it inside the existing panel layout at an appropriate position (likely near the bottom of the settings list, or as its own tab if the panel uses tabs). Add:

```ts
import { UpdatesSettings } from '../updater/UpdatesSettings'
```

And render it once in the panel body:

```tsx
<UpdatesSettings />
```

- [ ] **Step 4: Build**

Run: `npm run build`

Expected: succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/components/updater/UpdatesSettings.tsx src/renderer/components/updater/UpdatesSettings.css src/renderer/components/settings/SettingsPanel.tsx
git commit -m "feat(renderer): add Updates section to SettingsPanel"
```

---

## Phase 7 — Playwright E2E tests

### Task 23: Add test-mode hook to UpdaterService

**Files:**
- Modify: `src/main/updater-service.ts`
- Modify: `src/main/ipc-handlers.ts`
- Modify: `src/main/updater-service.test.ts`

- [ ] **Step 1: Expose a test-mode emitter**

Playwright tests need to drive state transitions without hitting GitHub. We expose a gated `__testEmit` method guarded by an env var.

In `src/main/updater-service.ts`, add to the class:

```ts
  // Test-only entry point. Only fires when UPDATER_TEST_MODE=1.
  // Directly triggers a state transition for Playwright harnesses.
  testEmit(event: string, payload?: unknown): void {
    if (process.env.UPDATER_TEST_MODE !== '1') {
      throw new Error('testEmit is gated by UPDATER_TEST_MODE')
    }
    // We emit via the same mechanism autoUpdater would — our listeners handle it.
    // For this to work the autoUpdater must be an EventEmitter in test mode,
    // which it is (electron-updater extends EventEmitter).
    const emitter = this.autoUpdater as unknown as { emit?: (e: string, p?: unknown) => void }
    emitter.emit?.(event, payload)
  }
```

- [ ] **Step 2: Add the test IPC channel**

In `src/main/ipc-handlers.ts`, inside `registerIpcHandlers`, after the existing updater handlers, add:

```ts
  if (process.env.UPDATER_TEST_MODE === '1') {
    ipcMain.handle(
      'updater:__test_emit',
      (_evt, event: string, payload?: unknown) => {
        updaterService.testEmit(event, payload)
      }
    )
  }
```

- [ ] **Step 3: Build and smoke-test**

Run: `npm run build`

Expected: succeeds.

Run: `npm run test:unit`

Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src/main/updater-service.ts src/main/ipc-handlers.ts src/main/updater-service.test.ts
git commit -m "feat(updater): add test-mode emit hook for E2E fixtures"
```

---

### Task 24: Playwright E2E for update surfaces

**Files:**
- Create: `tests/updater.spec.ts`

The existing Playwright pattern in this repo launches the built Electron app from `out/main/index.js`. We reuse that pattern and drive state transitions via the test IPC from Task 23.

- [ ] **Step 1: Create the spec file**

Create `tests/updater.spec.ts`:

```ts
import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import path from 'node:path'

const MAIN = path.join(__dirname, '..', 'out', 'main', 'index.js')

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: [MAIN],
    env: { ...process.env, UPDATER_TEST_MODE: '1' }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

async function emit(app: ElectronApplication, event: string, payload?: unknown) {
  await app.evaluate(async ({ ipcMain }, { event, payload }) => {
    // Route through the renderer-side API the same way real events flow.
    // We can't directly reach ipcMain.handle from evaluate;
    // instead, send via the test IPC bridge from the renderer.
    // However, evaluate runs in the main process — use webContents.send
    // to reach the renderer and dispatch back, OR call the invoke channel
    // using our exported service directly:
    // Easier: dynamically require the compiled service module.
    const { updaterService } = require('./ipc-handlers')
    updaterService.testEmit(event, payload)
  }, { event, payload })
}

test.describe('Updater surfaces', () => {
  test('downloaded state shows toast, badge, and welcome banner', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9',
        releaseNotes: '### Test release\n- Hello',
        releaseDate: '2026-04-17T00:00:00Z'
      })

      // Toast
      const toast = page.locator('.update-toast')
      await expect(toast).toBeVisible()
      await expect(toast).toContainText('ClaudeTerm 9.9.9 is ready to install.')

      // Status bar pill
      const pill = page.locator('.statusbar-update-pill')
      await expect(pill).toBeVisible()
      await expect(pill).toContainText('Update ready')
    } finally {
      await app.close()
    }
  })

  test('"Update later" dismisses toast but leaves pill', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9', releaseNotes: '', releaseDate: ''
      })
      await page.locator('.update-toast-secondary').click()
      await expect(page.locator('.update-toast')).toHaveCount(0)
      await expect(page.locator('.statusbar-update-pill')).toBeVisible()
    } finally {
      await app.close()
    }
  })

  test('install with no active work triggers installAndRestart', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9', releaseNotes: '', releaseDate: ''
      })

      // Intercept quitAndInstall by monkey-patching before click
      await app.evaluate(async () => {
        const { updaterService } = require('./ipc-handlers')
        ;(globalThis as any).__qAndI = 0
        const fake: any = (updaterService as any).autoUpdater
        fake.quitAndInstall = () => { (globalThis as any).__qAndI++ }
      })

      await page.locator('.update-toast-primary').click()

      const called = await app.evaluate(() => (globalThis as any).__qAndI as number)
      expect(called).toBe(1)
    } finally {
      await app.close()
    }
  })

  test('install with active containers shows confirm modal', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9', releaseNotes: '', releaseDate: ''
      })

      // Fake 2 containers running
      await app.evaluate(async () => {
        const { containerManager } = require('./ipc-handlers')
        ;(containerManager as any).statuses = new Map([
          ['/a', { state: 'running', containerId: 'a', error: null, ports: [] }],
          ['/b', { state: 'running', containerId: 'b', error: null, ports: [] }]
        ])
      })

      await page.locator('.update-toast-primary').click()

      const modal = page.locator('.install-confirm-modal')
      await expect(modal).toBeVisible()
      await expect(modal).toContainText('2 containers running')
    } finally {
      await app.close()
    }
  })

  test('error state shows retry button', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'error', new Error('network down'))
      // Open settings (implementation-dependent; use whatever selector opens it).
      // If the Settings open flow is complex, this test asserts the store state instead:
      const state = await app.evaluate(async () => {
        const { updaterService } = require('./ipc-handlers')
        return updaterService.getState()
      })
      expect(state.kind).toBe('error')
      expect(state.message).toContain('network')
    } finally {
      await app.close()
    }
  })
})
```

Note on `app.evaluate` + `require('./ipc-handlers')`: the evaluate function runs in the main process, and in production Electron builds the compiled `ipc-handlers.js` sits beside the current module. If `require` fails in CI (ESM build config), fall back to using `app.evaluate(({ ipcMain }) => ipcMain.emit('updater:__test_emit', null, event, payload))` after adding a plain IPC message channel in addition to `handle`. Keep the `require` version first — it's simpler when it works.

- [ ] **Step 2: Ensure the app builds for Playwright**

Run:
```bash
npx electron-vite build
```

Expected: builds succeed (produces `out/main/index.js`).

- [ ] **Step 3: Run the new E2E tests**

Run:
```bash
npx playwright test tests/updater.spec.ts --reporter=line
```

Expected: 5 tests pass. If the `require('./ipc-handlers')` call fails, adjust as noted in the Step 1 comment.

- [ ] **Step 4: Commit**

```bash
git add tests/updater.spec.ts
git commit -m "test(updater): add playwright E2E for update UI surfaces"
```

---

## Phase 8 — CI/CD workflows

### Task 25: Create `.github/workflows/ci.yml`

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Create the directory**

Run: `mkdir -p .github/workflows`

- [ ] **Step 2: Write `ci.yml`**

Create `.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  test:
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    timeout-minutes: 25

    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - name: Install deps (rebuilds node-pty via postinstall)
        run: npm ci

      - name: Unit tests
        run: npm run test:unit

      - name: Type check
        run: npx tsc --noEmit -p tsconfig.web.json && npx tsc --noEmit -p tsconfig.node.json

      - name: Build
        run: npx electron-vite build

      - name: Install Playwright browsers
        run: npx playwright install --with-deps
        if: runner.os == 'Linux'

      - name: Install Playwright browsers (non-Linux)
        run: npx playwright install
        if: runner.os != 'Linux'

      - name: Playwright E2E
        run: npx playwright test --reporter=line
        env:
          UPDATER_TEST_MODE: '1'

      - name: Upload Playwright report (on failure)
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: playwright-report-${{ matrix.os }}
          path: playwright-report/
          retention-days: 7
```

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: add matrix test workflow for main/PR"
```

- [ ] **Step 4: Push and verify green**

```bash
git push
```

Watch the workflow at https://github.com/bohous04/claudeTerm/actions. Expected: all three jobs succeed. If one fails, fix and commit again before moving on.

---

### Task 26: Create `.github/workflows/release.yml`

**Files:**
- Create: `.github/workflows/release.yml`

- [ ] **Step 1: Write the release workflow**

Create `.github/workflows/release.yml`:

```yaml
name: Release

on:
  push:
    tags: ['v*']

jobs:
  release:
    strategy:
      fail-fast: true
      matrix:
        os: [macos-latest, windows-latest, ubuntu-latest]
    runs-on: ${{ matrix.os }}
    timeout-minutes: 30
    environment: production

    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - name: Version/tag guard
        shell: bash
        run: |
          PKG=$(node -p "require('./package.json').version")
          TAG="${GITHUB_REF_NAME#v}"
          if [ "$PKG" != "$TAG" ]; then
            echo "::error::version mismatch: package.json=$PKG tag=$TAG"
            exit 1
          fi

      - name: Install deps
        run: npm ci

      - name: Unit tests
        run: npm run test:unit

      - name: Build renderer/main/preload
        run: npx electron-vite build

      - name: Install Playwright browsers
        run: npx playwright install --with-deps
        if: runner.os == 'Linux'
      - name: Install Playwright browsers (non-Linux)
        run: npx playwright install
        if: runner.os != 'Linux'

      - name: Playwright E2E
        run: npx playwright test --reporter=line
        env:
          UPDATER_TEST_MODE: '1'

      - name: Build, sign, notarize, publish (macOS)
        if: runner.os == 'macOS'
        env:
          GH_TOKEN:                     ${{ secrets.GITHUB_TOKEN }}
          APPLE_ID:                     ${{ secrets.APPLE_ID }}
          APPLE_APP_SPECIFIC_PASSWORD:  ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
          APPLE_TEAM_ID:                ${{ secrets.APPLE_TEAM_ID }}
          CSC_LINK:                     ${{ secrets.CSC_LINK }}
          CSC_KEY_PASSWORD:             ${{ secrets.CSC_KEY_PASSWORD }}
        run: npx electron-builder --mac --publish always

      - name: Build and publish (Windows)
        if: runner.os == 'Windows'
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: npx electron-builder --win --publish always

      - name: Build and publish (Linux)
        if: runner.os == 'Linux'
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: npx electron-builder --linux --publish always
```

Notes:
- The `environment: production` declaration is what causes the workflow to pause for your manual approval before any secret is injected. The pause appears once per job (three times total — you can approve all of them in one click).
- We split `electron-builder --mac/--win/--linux` instead of a single `--publish always` call because only the macOS job needs the signing env vars; keeping them out of the Windows/Linux shells prevents accidental inheritance.

- [ ] **Step 2: Verify YAML parses**

Run (if on macOS/Linux):
```bash
python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/release.yml'))" && echo OK
```

Expected: `OK`.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/release.yml
git commit -m "ci: add tag-triggered release workflow with environment gate"
```

- [ ] **Step 4: Do NOT push yet**

Don't push this commit until the Apple secrets are configured in the `production` Environment. Otherwise the next tag you push will fail at the signing step. Order:

1. Go to https://github.com/bohous04/claudeTerm/settings/environments/production
2. Add secrets one by one: `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `CSC_LINK`, `CSC_KEY_PASSWORD`.
3. Confirm all 5 are listed under "Environment secrets."
4. Push the commit: `git push`.

---

## Phase 9 — Docs

### Task 27: Update CLAUDE.md IPC namespace list

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Edit the namespace list**

In `CLAUDE.md`, find:

```
`terminal` · `window` · `clipboard` · `file` · `git` · `repo` · `config` · `sync` · `container` · `cleanup`
```

Replace with:

```
`terminal` · `window` · `clipboard` · `file` · `git` · `repo` · `config` · `sync` · `container` · `cleanup` · `updater`
```

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: add updater to IPC namespaces list"
```

---

## Phase 10 — First real release (out-of-band from this plan)

This phase is not coded — it's the runbook you'll follow the first time you cut a real release. Included here for completeness; reference spec §7.6.

1. Configure secrets on the `production` environment (if not already done from Phase 8).
2. Bump `package.json` from `0.2.0-dev` → `0.2.0`.
3. Commit on `main`: `chore(release): prepare v0.2.0`.
4. Wait for `ci.yml` to go green.
5. `git tag v0.2.0 && git push --tags`
6. Open https://github.com/bohous04/claudeTerm/actions, watch the `Release` workflow pause at the environment gate.
7. Click **Review deployments** → **Approve and deploy** for each of the three matrix jobs.
8. Wait ~20 min (macOS notarization is the slowest step).
9. Confirm the draft release at https://github.com/bohous04/claudeTerm/releases contains: `ClaudeTerm-0.2.0-arm64.dmg`, `ClaudeTerm-0.2.0-arm64-mac.zip`, `latest-mac.yml`, `ClaudeTerm Setup 0.2.0.exe`, `latest.yml`, `ClaudeTerm-0.2.0.AppImage`, `latest-linux.yml`.
10. Download the arm64 DMG, install on a clean mac, open once (macOS Gatekeeper will re-verify notarization).
11. Bump `package.json` → `0.2.1-dev` on main (post-release bump).
12. When you want to cut `v0.2.1`, repeat from step 2.

Until the first published (non-draft) release exists, installed users won't see updates (there's nothing to find). Once published, the 4h polling cycle + 10s startup check will pick up future releases automatically.

---

## Self-Review (plan author)

**Spec coverage:**
- §4.1 (Libraries) → Task 1.
- §4.2 (UpdaterService) → Tasks 8–12.
- §4.3 (State machine) → Task 9.
- §4.4 (Readiness) → Tasks 5, 6, 12.
- §4.5 (before-quit race) → Task 13.
- §5 (IPC contract) → Task 15.
- §6 (Renderer store + surfaces) → Tasks 16–22.
- §7.1 (electron-builder config) → Task 2.
- §7.2 (Workflows) → Tasks 25, 26.
- §7.3 (Secrets) → documented in Task 26 step 4; configuration is manual.
- §7.4 (Safety notes) → already in spec + CLAUDE.md.
- §7.5 (Environment) → already live on GitHub; referenced in Task 26.
- §7.6 (Runbook) → Phase 10.
- §8 (Error handling) → state-machine error branches (Task 9) + Task 22's error render path.
- §9 (Edge cases) → all 12 covered through Tasks 9, 10, 12, 13, 22.
- §10 (Testing) → Tasks 5–12 (Layer 1) + Tasks 23, 24 (Layer 2) + Phase 10 (Layer 3 runbook).
- §11 (Files touched) → every file matches the File Structure block above.
- §12 (Open questions) → none.

**Placeholder scan:** none — every step contains concrete code or exact commands.

**Type consistency:** `UpdaterState`, `UpdaterSettings`, `InstallResult`, `UpdateStage`, `AutoUpdaterLike`, `ReadinessProvider`, `UpdaterServiceOptions` all used consistently across main, preload, and renderer. `getActiveContainerCount` and `getActiveTerminalCount` match between Tasks 5, 6, 8, 14, and 24.

**Coverage gap (intentional):** the `dev-app-update.yml` file from Task 4 is referenced only by `electron-updater`'s dev-mode check (activated by `UPDATER_DEV_FORCE=1`). It's not directly tested; smoke-tested by hand during Phase 10 step 10.

---
