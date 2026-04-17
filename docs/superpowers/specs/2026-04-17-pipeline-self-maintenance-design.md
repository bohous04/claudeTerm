# Pipeline Self-Maintenance — Design

**Date:** 2026-04-17
**Status:** Approved via brainstorming
**Scope:** Add two orthogonal improvements on top of the auto-update pipeline:
1. **Dependabot** to keep GitHub Actions versions and npm dependencies current without manual work.
2. **Release artifact sanity checks** to automatically verify each build's signing, notarization, and update-metadata integrity before a human reviews the draft release.

## 1. Problem

After the auto-update feature landed (spec `2026-04-17-auto-update-design.md`), two gaps remain:

1. **Stale pipeline drift.** `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4` and the npm dependency tree will age. Without a maintenance story, in 12 months the CI workflows will reference deprecated Action versions and ship an app bundle that contains several-hundred patch-level stale npm dependencies.
2. **Silent release breakage.** `electron-builder --publish always` builds, signs, notarizes, and uploads in a single command. If notarization silently fails (credential expiry, stapling miss), the uploaded artifact is broken but the workflow exits green. The human reviewing the draft release has no automated signal that something's wrong — only an end user would discover it by attempting an update.

Both are "known future problems" — low urgency right now, high cost to fix retroactively.

## 2. Non-goals

- Full end-to-end "install old version and verify auto-update succeeds" testing. That's Option C in the brainstorm and is deferred until after the first real release.
- Auto-merging Dependabot PRs. Every bump still requires a human review.
- Dependabot for other ecosystems (Docker, Terraform, etc.) — we don't use them.
- Security scanning tools (CodeQL, Snyk). Out of scope; add later if wanted.

## 3. Part A — Dependabot

### 3.1 Configuration

New file: `.github/dependabot.yml`.

```yaml
version: 2
updates:
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
    labels: ["dependencies", "github-actions"]

  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
    labels: ["dependencies", "npm"]
    groups:
      minor-patch:
        update-types: ["minor", "patch"]
    open-pull-requests-limit: 5
```

### 3.2 Design decisions

- **Weekly (Monday).** Daily = PR spam for a solo project; monthly = too much drift. Weekly is the comfortable middle.
- **`github-actions` ecosystem first.** Low churn, high signal. Stale actions occasionally get archived and break builds out of nowhere.
- **`npm` with group minor/patch, majors separate.** Batching patches reduces noise (one PR for 12 patch bumps instead of 12 PRs); majors remain individual because each is a potential breaking change that deserves its own review.
- **`open-pull-requests-limit: 5`.** Guards against Dependabot opening 40 PRs the first run. If more than 5 PRs are open, Dependabot stops creating new ones until existing ones close.
- **No auto-reviewers.** Solo project; PRs land in your notifications anyway.

### 3.3 Expected behavior

1. First Monday after the config lands: Dependabot scans, opens up to 5 PRs targeting `main`.
2. Each PR triggers the existing `ci.yml` matrix (ubuntu/macos/windows, unit tests + Playwright).
3. You review each PR's diff (usually trivial), check CI went green, merge or close.
4. Each merge triggers a tiny `main` commit and a new CI run. No release is cut.
5. Weekly rhythm continues.

If you go on vacation, the limit caps the backlog at 5 PRs; nothing weird happens.

## 4. Part B — Release artifact sanity check

### 4.1 Where the checks run

Added as new steps in `.github/workflows/release.yml`, **after** each platform's existing `electron-builder --{mac,win,linux} --publish always` step.

**Why after, not before:** splitting electron-builder's build-and-upload into two commands requires `--publish never` then a manual re-upload (using `gh release upload` or a second electron-builder run that rebuilds). Both add complexity for no real safety gain — the release is created as a **draft** (from `package.json`'s `publish.releaseType: "draft"`), so bad artifacts in a draft are invisible to users. A failed sanity-check step fails the job, which is your signal in the Actions UI to delete the draft and re-tag.

### 4.2 What each platform checks

**macOS (arm64)** — runs only if `runner.os == 'macOS'`:

```bash
APP="$(find dist -maxdepth 3 -name ClaudeTerm.app -type d | head -1)"
[ -n "$APP" ] || { echo "::error::No .app bundle found in dist/"; exit 1; }

# 1. The .app is signed and seal is intact
codesign --verify --deep --strict --verbose=2 "$APP"

# 2. Gatekeeper would approve it (notarization stapled)
spctl --assess --type execute --verbose=2 "$APP"

# 3. latest-mac.yml is valid YAML and references a real file on disk
python3 - <<'PY'
import yaml, os, sys
with open('dist/latest-mac.yml') as f:
    meta = yaml.safe_load(f)
for entry in meta.get('files', []):
    path = os.path.join('dist', entry['url'])
    if not os.path.exists(path):
        sys.exit(f"latest-mac.yml references {entry['url']} but file does not exist")
print(f"latest-mac.yml OK: {len(meta.get('files', []))} artifacts")
PY
```

**Windows** — runs only if `runner.os == 'Windows'`:

```powershell
# 1. NSIS installer exists and is non-trivial size
$exe = Get-ChildItem dist -Filter "ClaudeTerm*Setup*.exe" | Select-Object -First 1
if (-not $exe) { throw "No NSIS installer found in dist/" }
if ($exe.Length -lt 50MB) { throw "NSIS installer suspiciously small: $($exe.Length) bytes" }

# 2. latest.yml is valid YAML and references real files
python -c @"
import yaml, os, sys
with open('dist/latest.yml') as f:
    meta = yaml.safe_load(f)
for entry in meta.get('files', []):
    path = os.path.join('dist', entry['url'])
    if not os.path.exists(path):
        sys.exit(f'latest.yml references {entry[\"url\"]} but file does not exist')
print(f'latest.yml OK: {len(meta.get(\"files\", []))} artifacts')
"@
```

**Linux** — runs only if `runner.os == 'Linux'`:

```bash
APPIMAGE="$(find dist -maxdepth 2 -name 'ClaudeTerm-*.AppImage' | head -1)"
[ -n "$APPIMAGE" ] || { echo "::error::No .AppImage found"; exit 1; }
[ -x "$APPIMAGE" ] || { echo "::error::AppImage is not executable"; exit 1; }

python3 - <<'PY'
import yaml, os, sys
with open('dist/latest-linux.yml') as f:
    meta = yaml.safe_load(f)
for entry in meta.get('files', []):
    path = os.path.join('dist', entry['url'])
    if not os.path.exists(path):
        sys.exit(f"latest-linux.yml references {entry['url']} but file does not exist")
print(f"latest-linux.yml OK: {len(meta.get('files', []))} artifacts")
PY
```

### 4.3 Design decisions

- **Skip checking Windows PE structure / AppImage signature.** Electron-builder doesn't have known silent failure modes for these; the size+existence check is enough.
- **Skip Windows `codesign` equivalent.** No Windows cert → nothing to verify.
- **Python for YAML parsing on all platforms.** The GitHub-hosted runners ship python3 on Linux and macOS, and python on Windows. Avoids pulling in a separate YAML tool.
- **`--deep --strict` on macOS codesign.** `--deep` recurses into nested frameworks/executables inside the bundle (Electron's Helper apps, etc.). `--strict` rejects signatures that were valid historically but don't meet current tightened requirements. This is what Apple Gatekeeper will do on the end user's machine, so we test to the same bar.
- **`spctl --assess --type execute`.** This is what Gatekeeper does when a user double-clicks the app. If this returns non-zero, the user would see "App can't be opened because..." — exactly the failure mode we want to prevent.

### 4.4 Failure behavior

- Any check failure → step exits non-zero → job fails → matrix's `fail-fast: true` cancels sibling jobs → you see the red ✗ in the Actions UI.
- The draft release already exists with (possibly partial) artifacts.
- You delete the draft release manually in the GitHub UI, fix the underlying issue (e.g., rotate the notarization app-specific password), re-tag, re-run.

We deliberately do NOT auto-delete the draft on failure — the draft and its build logs are useful diagnostic material.

## 5. Files touched

**New:**
- `.github/dependabot.yml`

**Modified:**
- `.github/workflows/release.yml` — three new validation steps (one per platform), each conditional on `runner.os`.

## 6. Testing strategy

- **Dependabot:** not unit-testable. Verified by the first Monday after merge — if Dependabot opens a PR, it works. No automation needed.
- **Release sanity checks:** also hard to unit-test in isolation (they rely on the output layout of `electron-builder`). Tested live during the first real release (manual runbook step). Adding a Vitest layer would require mocking `electron-builder`'s output structure, and the mock would drift from reality — more code than value.
- **Regression coverage:** the existing `ci.yml` Playwright tests already run on every commit, including the commit that adds these workflow changes.

## 7. Open questions

None.

## 8. Follow-ups (explicitly not in this spec)

- **Option C** — auto-update E2E smoke test (install v0.2.0, wait, verify upgrade to v0.2.1). Revisit after 3–5 real releases.
- **Auto-merge for patch-only Dependabot PRs** once CI is consistently green. Can enable via GitHub's auto-merge feature or a tiny custom Action. Defer until patterns are visible.
- **Security scanning** (CodeQL). Free for public repos; add if a real threat scenario emerges.
