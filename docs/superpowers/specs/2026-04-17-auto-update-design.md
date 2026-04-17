# ClaudeTerm Auto-Update — Design

**Date:** 2026-04-17
**Status:** Approved via brainstorming
**Scope:** Build the CI/CD release pipeline and in-app auto-update feature for ClaudeTerm.

---

## 1. Problem

ClaudeTerm (v0.1.0) has no packaging, no release pipeline, and no way for users to receive new versions. We need:

1. A repeatable, test-gated build pipeline that produces installers for macOS (arm64), Windows, and Linux.
2. An in-app updater that automatically checks for new releases, downloads them in the background, and lets the user install on their own terms.
3. A CI/CD setup that makes it hard to ship a broken release ("so I won't break production versions").

## 2. Non-goals

- **Auto-install on quit.** The user explicitly chose "download auto, install only on click." `autoInstallOnAppQuit` stays `false`.
- **Beta/pre-release channels.** Single `stable` channel for now; the config key is typed to make adding `beta` later a non-breaking change.
- **macOS universal builds** (arm64 + x64 Intel). Shipping arm64 only; can add x64 later if demand appears.
- **Windows code signing.** Will ship unsigned NSIS installer (one-time SmartScreen warning per user per version). Can add an EV cert later.
- **Custom update server / CDN.** GitHub Releases is the provider.
- **Mandatory / force-install updates.** Users always have the option to click "Update later."
- **Telemetry** for update success/failure rates. Logs land locally via `electron-log`; no phone-home.

## 3. User experience (chosen: Option C — auto-check + auto-download, manual install)

1. App checks for updates ~10 s after launch, then every 4 h.
2. If an update is found, download starts immediately in the background.
3. When download completes, the user sees:
   - A **toast in the bottom-right** ("ClaudeTerm 0.3.0 is ready to install" / `Update later` / `Install`).
   - A **status-bar badge** ("Update ready ↻"), clickable to open Settings → Updates.
   - A **banner on the Welcome screen**, if visible.
   - A **Settings → Updates** section with full state, current version, release notes, and the Install button.
4. Clicking **Install**:
   - If containers are running or terminals are active → shows a confirmation modal with counts.
   - Otherwise → quits the app and installs the new version; relaunches on completion.
5. Clicking **Update later** → dismisses the toast for this version only; the badge/Settings still show the update. The dismissal auto-resets if a newer version is found.
6. Users can also manually click **Check for updates** in Settings at any time.

Settings exposes one toggle: "Check for updates automatically every 4 hours" (default on).

## 4. Architecture

### 4.1 Libraries

- `electron-builder` (dev) — packager producing `.dmg`, `.zip`, `.exe` (NSIS), `.AppImage`, plus the `latest-*.yml` metadata the updater consumes.
- `electron-updater` (runtime) — update client running in the main process.
- `electron-log` (runtime) — wired to `autoUpdater.logger` so update attempts are traceable.
- `vitest` (dev) — unit test runner for `UpdaterService` logic. Chosen because the repo has no unit runner yet and Vitest integrates cleanly with electron-vite.

### 4.2 Main-process service

**File:** `src/main/updater-service.ts` (new, matches the existing "standalone service class" pattern).

```ts
type UpdaterState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date'; checkedAt: number }
  | { kind: 'available'; version: string; releaseNotes: string; releaseDate: string }
  | { kind: 'downloading'; version: string; percent: number; bytesPerSecond: number; transferred: number; total: number }
  | { kind: 'downloaded'; version: string; releaseNotes: string; releaseDate: string }
  | { kind: 'error'; message: string; stage: 'check' | 'download' | 'install' }

class UpdaterService {
  init(mainWindow: BrowserWindow): void
  async checkNow(): Promise<void>
  async installAndRestart(force: boolean): Promise<{ confirmNeeded?: { containers: number; terminals: number } }>
  getState(): UpdaterState
  dispose(): void
}
```

Wiring to `electron-updater`:

- `autoUpdater.autoDownload = true`
- `autoUpdater.autoInstallOnAppQuit = false`
- Listeners (`checking-for-update`, `update-not-available`, `update-available`, `download-progress`, `update-downloaded`, `error`) each map to one state transition in a single `switch`.

Scheduling: `setTimeout(checkNow, 10_000)` on `app.whenReady()` after window creation; then `setInterval(checkNow, 4 * 60 * 60 * 1000)`. Interval cleared in `dispose()` (called from `before-quit`).

Dev-mode guard: `init()` returns early unless `!is.dev || process.env.UPDATER_DEV_FORCE === '1'`.

### 4.3 State machine

```
idle → checking → up-to-date → idle
        └── available → downloading → downloaded → installing → (process exits)
                                │
                                └── error → (retain last-known version info) → idle
```

Guards:

- `checkNow()` is a no-op if state is `checking`, `downloading`, or `downloaded`.
- `installAndRestart()` errors if state is not `downloaded`.
- Concurrent `checkNow` calls debounce to one in-flight promise.

### 4.4 Pre-install readiness check

New methods on existing services:

- `ContainerManager.getActiveContainerCount(): number`
- `PtyManager.getActiveTerminalCount(): number`

`installAndRestart(false)` checks both. If either is > 0, it returns `{ confirmNeeded: { containers, terminals } }` without quitting. Renderer shows a confirm modal; on accept it calls `installAndRestart(true)` which calls `autoUpdater.quitAndInstall(false, true)` (non-silent, re-run after install).

### 4.5 Containers-quit race fix

Current `src/main/index.ts`:

```ts
app.on('before-quit', async () => {
  await containerManager.stopAll()
})
```

Problem: `before-quit` is async but Electron does not wait for the promise; `quitAndInstall` can replace the binary before `docker stop` returns. Fix:

```ts
let cleanupDone = false
app.on('before-quit', async (event) => {
  if (cleanupDone) return
  event.preventDefault()
  await containerManager.stopAll()
  cleanupDone = true
  app.exit(0)
})
```

This ensures cleanup finishes before the installer runs.

## 5. IPC contract

New namespace on `ElectronAPI` (`src/preload/types.ts`):

```ts
interface UpdaterAPI {
  getState(): Promise<UpdaterState>
  getCurrentVersion(): Promise<string>
  getSettings(): Promise<UpdaterSettings>
  setSettings(s: Partial<UpdaterSettings>): Promise<void>

  checkNow(): Promise<void>
  installAndRestart(opts?: { force?: boolean }): Promise<{ confirmNeeded?: { containers: number; terminals: number } }>

  onStateChange(cb: (state: UpdaterState) => void): () => void
  onError(cb: (e: { message: string; stage: string }) => void): () => void
}

interface UpdaterSettings {
  autoCheckEnabled: boolean     // default true
  channel: 'stable'             // union, for forward compat
}
```

Channels:

- Invoke: `updater:getState`, `updater:getCurrentVersion`, `updater:getSettings`, `updater:setSettings`, `updater:checkNow`, `updater:installAndRestart`
- Broadcast (main → renderer): `updater:state-change`, `updater:error`

New persisted config keys in `ConfigService.getDefaults()`:

- `updaterAutoCheckEnabled: boolean` (default `true`)
- `updaterChannel: 'stable'`

## 6. Renderer UI

### 6.1 Zustand store

`src/renderer/stores/updaterStore.ts`:

```ts
interface UpdaterStore {
  state: UpdaterState
  currentVersion: string
  autoCheckEnabled: boolean
  toastDismissed: boolean          // per-version; resets on new downloaded version

  setState, setCurrentVersion, setAutoCheck, dismissToast, resetToastForVersion
}
```

`App.tsx` mounts the subscription to `window.api.updater.onStateChange` and `onError` exactly once on mount, hydrates initial state with `getState()` and `getCurrentVersion()`.

### 6.2 Surfaces

**Settings → Updates section** (added to `SettingsPanel.tsx`): current version, status line that swaps per state, "Check for updates" button, inline-collapsible release notes (rendered via existing `marked`), "Install & Restart" button when downloaded, toggle for auto-check.

**Status-bar badge** (existing status bar): hidden when idle/up-to-date/error; shows small spinner `Updating…` during downloading; shows clickable pill `Update ready ↻` when downloaded. Pill uses `var(--accent)` background with `var(--bg-primary)` text (follows the existing CLAUDE.md status-bar contrast rule). Click → opens Settings → Updates.

**Welcome screen banner** (added to `WelcomeScreen.tsx`): shows only in `downloaded` state, single-line banner with `Install & Restart` / `Later`. Respects `toastDismissed`.

**Bottom-right toast** (new component — `src/renderer/components/updater/UpdateToast.tsx`):

- Fixed position `bottom: 16px; right: 16px`, ~360px wide, slides in from right, z-index above dock and status bar, below modals.
- Card with `var(--bg-secondary)` background, `var(--border)`, shadow, orange left accent bar.
- Two actions: `Update later` (dismisses) and `Install` (calls `installAndRestart`).
- Shows only when state is `downloaded` and `!toastDismissed`.
- `prefers-reduced-motion`: slide animation skipped.
- `role="dialog"` / `aria-live="polite"`, focuses the primary action on mount, Esc dismisses.

**Active-work confirm modal** (new — `src/renderer/components/updater/InstallConfirmModal.tsx`): shown only when `installAndRestart` returns `confirmNeeded`. Copy lists counts (with correct singular/plural) and warns that containers will stop and terminals will end. Primary action "Install anyway" re-calls `installAndRestart({ force: true })`.

### 6.3 Accessibility & theming

- All colors via CSS custom properties; no hardcoded hex (follows CLAUDE.md theme rules). Orange accent is `var(--accent)` / `#e8a048`.
- Timestamps rendered as `<time>` with full ISO in `title`.
- Status-bar badge has `aria-label="Update ready, click to install"`.
- Modal and toast focusable, Esc-dismissable; toast uses `aria-live="polite"` not `assertive` (non-urgent).

## 7. Distribution pipeline

### 7.1 `package.json` additions

- Bump `version` to `0.2.0` on first real release (manual, per tag).
- New scripts:
  - `dist` — `electron-builder` build for the current platform.
  - `dist:mac` / `dist:win` / `dist:linux` — local debugging.
  - `test:unit` — `vitest run`.
- New `build` block (`electron-builder` config):
  - `appId: 'com.claudeterm.app'`, `productName: 'ClaudeTerm'`.
  - macOS: target `dmg` + `zip` (Squirrel.Mac requires the zip), arm64 only, `hardenedRuntime: true`, `gatekeeperAssess: false`, entitlements for notarization.
  - Windows: target `nsis`.
  - Linux: target `AppImage`.
  - `files` glob includes `out/**`, `resources/**`, `package.json`.
  - `publish: { provider: 'github', owner: 'bohous04', repo: 'claudeTerm', releaseType: 'draft' }`.

### 7.2 GitHub Actions workflows

**`.github/workflows/ci.yml`** (every push to `main` + every PR):

```yaml
name: CI
on:
  push: { branches: [main] }
  pull_request:
jobs:
  test:
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci          # triggers electron-rebuild of node-pty
      - run: npm run test:unit
      - run: npm run build
      - run: npx playwright install --with-deps
      - run: npx playwright test
        env: { UPDATER_TEST_MODE: '1' }
```

No signing, no artifacts, no publishing.

**`.github/workflows/release.yml`** (tag push `v*` only):

```yaml
name: Release
on:
  push: { tags: ['v*'] }
jobs:
  release:
    strategy:
      fail-fast: true
      matrix:
        os: [macos-latest, windows-latest, ubuntu-latest]
    runs-on: ${{ matrix.os }}
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - name: Version/tag guard
        shell: bash
        run: |
          PKG=$(node -p "require('./package.json').version")
          TAG="${GITHUB_REF_NAME#v}"
          [ "$PKG" = "$TAG" ] || { echo "version mismatch: pkg=$PKG tag=$TAG"; exit 1; }
      - run: npm ci
      - run: npm run test:unit
      - run: npm run build
      - run: npx playwright install --with-deps
      - run: npx playwright test
        env: { UPDATER_TEST_MODE: '1' }
      - name: Build, sign, notarize, publish
        env:
          GH_TOKEN:                     ${{ secrets.GITHUB_TOKEN }}
          APPLE_ID:                     ${{ secrets.APPLE_ID }}
          APPLE_APP_SPECIFIC_PASSWORD:  ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
          APPLE_TEAM_ID:                ${{ secrets.APPLE_TEAM_ID }}
          CSC_LINK:                     ${{ secrets.CSC_LINK }}
          CSC_KEY_PASSWORD:             ${{ secrets.CSC_KEY_PASSWORD }}
        run: npx electron-builder --publish always
```

The signing/publishing step runs under the `production` GitHub Environment (see §7.5) so every release pauses for manual approval before secrets are injected.

```yaml
# Added to the job (release.yml)
jobs:
  release:
    environment: production
```

Result: a GitHub Release in draft state with artifacts from all three OSes. Human opens the draft, verifies, clicks **Publish**. Only then do installed apps see it.

### 7.3 GitHub secrets required

All five Apple-related secrets live on the **`production` Environment**, not at repo level. Environment secrets are only injected when the job declares `environment: production`, which pauses for manual reviewer approval first. This means that even if a future workflow accidentally wires up with these secrets, they won't flow until someone approves the deployment.

- `APPLE_ID` — Apple ID email.
- `APPLE_APP_SPECIFIC_PASSWORD` — generated at appleid.apple.com (not the regular password).
- `APPLE_TEAM_ID` — 10-char ID from developer.apple.com membership page.
- `CSC_LINK` — base64 of the exported `.p12` Developer ID Application certificate (`base64 -i DeveloperID.p12 | pbcopy`).
- `CSC_KEY_PASSWORD` — password set when exporting the `.p12`.
- `GITHUB_TOKEN` — auto-provided by Actions.

No Windows secrets (unsigned). Linux needs nothing.

### 7.4 Secret safety notes (public-repo rules)

ClaudeTerm's repo is public. Secrets configured on the `production` environment are safe there **as long as we follow these rules**:

1. **Never commit the `.p12` file, the app-specific password, or any Apple credential to the repo.** The only Apple file in the repo is `build/entitlements.mac.plist` (XML declaring capabilities — no secrets). Everything else goes into Environment secrets via the web UI or `gh api`.
2. **Never add `pull_request_target` as a workflow trigger.** It runs with secrets in the *fork's* code context and is the #1 footgun for public repos. Our workflows use `push` (tags) and `pull_request` only — forked PRs can't read secrets.
3. **Pin third-party Actions to a commit SHA** (`some-org/some-action@<full-sha>`). Only official actions (`actions/*`) may be pinned to a major version. Official actions in this spec: `actions/checkout@v4`, `actions/setup-node@v4`.
4. **Never `echo` secrets or pass them into shell via string interpolation.** Use the `env:` block of a step; GitHub auto-masks known secret values, but custom base64/hex encoding can bypass the mask. If you need to base64-decode a secret, do it inside a step with the secret in `env:` and never write the decoded value to logs.
5. **Rotate on suspicion.** App-specific password → revoke at appleid.apple.com, regenerate, update `APPLE_APP_SPECIFIC_PASSWORD`. `.p12` → revoke at developer.apple.com, reissue, update `CSC_LINK` + `CSC_KEY_PASSWORD`. Both take < 5 min and need no code changes.

### 7.5 GitHub Environment protection rules

The `production` environment on GitHub is already configured (as of 2026-04-17):

- **Required reviewer:** `bohous04` (the repo owner). Every release workflow run pauses at the "Review deployments" gate. You click **Approve and deploy** in the Actions UI; only then are the Apple secrets injected.
- **Deployment branch policy:** tag pattern `v*` only. Pushes to `main` or arbitrary branches cannot target the environment even if a workflow tries.
- **Wait timer:** 0 (no forced delay).
- **Admins can bypass:** true (solo-dev quality-of-life — you can still force-deploy via the bypass button if you ever need to).

Management: edit in the GitHub UI at <https://github.com/bohous04/claudeTerm/settings/environments/production>, or via `gh api /repos/bohous04/claudeTerm/environments/production`.

### 7.6 Release runbook (first-time and steady-state)

1. Ensure `main` is green in `ci.yml`.
2. Bump `package.json` `version` in a commit on `main`.
3. Tag it: `git tag v0.x.y && git push --tags`.
4. `release.yml` starts, runs tests, then **pauses at the `production` environment gate**. Open the workflow run in the Actions UI, review the logs up to that point, and click **Approve and deploy**.
5. Build + sign + notarize + draft publish runs (~15–25 min total).
6. Open the draft release on GitHub, verify artifacts (`.dmg`, `.zip`, `.exe`, `.AppImage`, `latest-*.yml`).
7. Smoke-test: install the draft artifact on a clean macOS arm64 machine (or VM). Then publish a second `v0.x.y+1-rc` draft, wait on the first machine, observe toast → install → relaunches on the new version.
8. Edit release notes, click **Publish**.
9. Installed apps pick up the update within ~4 h (or on next restart + 10 s).

## 8. Error handling

Single error render path. Every error becomes `{ kind: 'error', message, stage }`; Settings shows it with a Retry button; status bar hides the update indicator when in error state (no false positives).

| Scenario | Stage | Message | Recovery |
|---|---|---|---|
| Network/GitHub unreachable | `check` | "Couldn't reach update server. Retrying in 4 hours." | Silent; 4 h retry. |
| Rate-limited | `check` | "Update server rate-limited; will try again shortly." | 4 h retry. |
| Metadata missing/malformed | `check` | "Update metadata unavailable." | 4 h retry. |
| Download fails | `download` | "Download failed — {reason}." | Retry button (after library's internal 3× retries). |
| Verification mismatch | `download` | "Update failed verification and was discarded." | State → `idle`, logs full detail. |
| macOS install refusal (cert mismatch / sideloaded) | `install` | "This install can't be auto-updated. Download the new version from our releases page." | Button → `shell.openExternal('https://github.com/bohous04/claudeTerm/releases')`. |
| Disk full | `download` | "Not enough disk space for update ({size} needed)." | Retry button. |
| Install called without downloaded update (race) | `install` | Toast: "Update no longer available." | State → `idle`, UI refreshes. |

Retry cadence: no custom backoff. The 4 h schedule plus the "Check for updates" button is the full recovery surface.

## 9. Edge cases

1. **Out-of-band update.** `app.getVersion()` is authoritative; next check transitions naturally. No code.
2. **Un-published after detection.** Hits the generic download-error path.
3. **Downgrade attempts.** `electron-updater` never downgrades; keep the default.
4. **Multi-version jumps.** Library always offers the latest; take that.
5. **"Later" + quit.** `autoInstallOnAppQuit = false`; download cache persists; next launch re-transitions to `downloaded` if still latest, or re-detects and replaces the cache if a newer version exists.
6. **Multi-window.** Single window today; service is a main-process singleton. Structural.
7. **Install-relaunch crash.** `quitAndInstall(false, true)` asks the installer to relaunch; if it crashes, user reopens manually.
8. **Containers + `quitAndInstall` race.** Fixed in §4.5 by `event.preventDefault()` + await + `app.exit(0)`.
9. **Forked PRs.** Release is tag-triggered only; forks only hit `ci.yml` which needs no secrets.
10. **Version/tag mismatch.** Release workflow fails fast (§7.2 guard).
11. **Notarization timeout.** macOS job has `timeout-minutes: 30`.
12. **node-pty native bindings.** Handled by running CI on real macOS/Windows/Linux runners with `npm ci` (postinstall triggers `electron-rebuild`).

## 10. Testing strategy

### 10.1 Layer 1 — Unit (Vitest)

`src/main/updater-service.test.ts`:

- State machine transitions: every success path and every error branch.
- Debounce: concurrent `checkNow` calls yield one in-flight promise.
- Scheduler: fake timers verify the 10 s first-check + 4 h interval + cleanup on `dispose()`.
- Pre-install readiness: both `ContainerManager.getActiveContainerCount` and `PtyManager.getActiveTerminalCount` contribute to `confirmNeeded`.
- `installAndRestart(false)` returns `confirmNeeded` when busy, proceeds when idle; `installAndRestart(true)` calls the install path.

Fakes the `autoUpdater` as a typed event emitter — no Electron, no network.

### 10.2 Layer 2 — Playwright E2E

New hidden test-mode: when `UPDATER_TEST_MODE=1`, `UpdaterService.init()` replaces the real `autoUpdater` with a scripted fake driven by a test-only IPC channel `updater:__test_emit` (registered only under that env flag; throws otherwise).

`tests/updater.spec.ts` cases:

- Downloaded state shows toast + status-bar badge + welcome banner; copy and version match.
- "Update later" dismisses the toast only; badge and settings persist.
- "Install" with no active work calls `installAndRestart`; test mode short-circuits the quit and records the call.
- "Install" with active containers/terminals shows the confirm modal with correct counts and pluralization.
- "Install anyway" re-calls with `force: true`.
- Error state shows Retry and hides the status-bar "ready" badge.
- Settings status line reflects every state after scripted transitions.

Uses the existing Playwright-electron launch pattern with `env: { UPDATER_TEST_MODE: '1' }`.

### 10.3 Layer 3 — Release smoke test (manual, human-run)

Documented in §7.4 step 6. Not automated; relies on a real signed artifact plus two rc tags.

Explicitly not tested in CI: real Squirrel.Mac install, real NSIS install, real notarization of every build, real network failures.

## 11. Files touched (implementation map)

**New:**

- `src/main/updater-service.ts`
- `src/main/updater-service.test.ts`
- `src/renderer/stores/updaterStore.ts`
- `src/renderer/components/updater/UpdateToast.tsx` + `.css`
- `src/renderer/components/updater/InstallConfirmModal.tsx` + `.css`
- `tests/updater.spec.ts`
- `.github/workflows/ci.yml`
- `.github/workflows/release.yml`
- `build/entitlements.mac.plist` (hardened runtime entitlements for notarization)
- `dev-app-update.yml` (dev-mode test config for `electron-updater`)

**Modified:**

- `package.json` — deps, scripts, `build` block, `publish` block.
- `src/main/index.ts` — instantiate `UpdaterService`, fix `before-quit` race.
- `src/main/container-manager.ts` — `getActiveContainerCount()`.
- `src/main/pty-manager.ts` — `getActiveTerminalCount()`.
- `src/main/ipc-handlers.ts` — register `updater:*` handlers.
- `src/main/config-service.ts` — add `updaterAutoCheckEnabled`, `updaterChannel` to defaults + `AppConfig`.
- `src/preload/types.ts` — add `UpdaterAPI`, `UpdaterState`, `UpdaterSettings`.
- `src/preload/index.ts` — bridge the namespace.
- `src/renderer/App.tsx` — mount the `onStateChange` / `onError` subscription; hydrate store.
- `src/renderer/components/settings/SettingsPanel.tsx` + `.css` — Updates section.
- `src/renderer/components/welcome/WelcomeScreen.tsx` — update banner (in `downloaded` state).
- `src/renderer/components/layout/StatusBar.tsx` + `StatusBar.css` — update badge pill.
- `CLAUDE.md` — add `updater` to the IPC namespaces list.

## 12. Open questions

None. All decisions captured above. Beta channel, Windows signing, and macOS universal builds are out of scope and can be added incrementally without changes to the state machine or IPC surface.
