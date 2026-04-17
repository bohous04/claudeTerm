# Pipeline Self-Maintenance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Dependabot to keep the pipeline's own dependencies (GitHub Actions, npm) current automatically, and add post-publish sanity checks to the release workflow that verify each built artifact is signed, notarized where applicable, and referenced correctly in its `latest-*.yml` update metadata.

**Architecture:** Two orthogonal additions. A single `.github/dependabot.yml` enables weekly dependency PRs. The existing `.github/workflows/release.yml` gains three new conditional validation steps (one per platform) that run right after the existing `electron-builder --publish always` step. Failure of a validation step fails the job, which is the signal to delete the draft release and re-tag. No new scripts, no new runtime code, no npm changes.

**Tech Stack:** GitHub Dependabot · GitHub Actions · `codesign` + `spctl` (macOS), PowerShell + `Get-ChildItem` (Windows), `test -x` + `find` (Linux), Python3 for YAML parsing on all platforms (preinstalled on GitHub-hosted runners).

**Reference:** `docs/superpowers/specs/2026-04-17-pipeline-self-maintenance-design.md` for the full rationale.

---

## File Structure

**New:**
- `.github/dependabot.yml` — Dependabot configuration.

**Modified:**
- `.github/workflows/release.yml` — three new validation steps appended to the existing job, each gated on `runner.os`.

That's it. No other files touched.

---

## Task 1: Add Dependabot configuration

**Files:**
- Create: `.github/dependabot.yml`

- [ ] **Step 1: Create `.github/dependabot.yml`**

The `.github/` directory already exists (the auto-update feature added the workflows). Create the Dependabot file with exactly this content:

```yaml
version: 2
updates:
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
    labels:
      - "dependencies"
      - "github-actions"

  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
    labels:
      - "dependencies"
      - "npm"
    groups:
      minor-patch:
        update-types:
          - "minor"
          - "patch"
    open-pull-requests-limit: 5
```

- [ ] **Step 2: Verify the YAML parses**

Run:
```bash
python3 -c "import yaml; yaml.safe_load(open('.github/dependabot.yml'))" && echo OK
```

Expected: `OK` on stdout, exit code 0.

- [ ] **Step 3: Sanity-check the Dependabot schema**

Dependabot's schema doesn't have a local validator, but we can at least check the fields are the right shape. Run:

```bash
python3 - <<'PY'
import yaml
with open('.github/dependabot.yml') as f:
    cfg = yaml.safe_load(f)
assert cfg['version'] == 2, f"expected version 2, got {cfg.get('version')}"
assert len(cfg['updates']) == 2, f"expected 2 ecosystems, got {len(cfg.get('updates', []))}"
ecos = [u['package-ecosystem'] for u in cfg['updates']]
assert 'github-actions' in ecos and 'npm' in ecos, f"missing ecosystems: {ecos}"
print("Dependabot config OK:", ecos)
PY
```

Expected: `Dependabot config OK: ['github-actions', 'npm']`.

- [ ] **Step 4: Commit**

```bash
git add .github/dependabot.yml
git commit -m "ci: add dependabot for github-actions and npm weekly bumps"
```

Do NOT push in this task. Pushing is a separate decision at the end of the plan.

---

## Task 2: Add macOS release artifact validation

**Files:**
- Modify: `.github/workflows/release.yml`

- [ ] **Step 1: Read the current release.yml to find the insertion point**

Open `.github/workflows/release.yml`. Locate the existing step:

```yaml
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
```

The validation step goes IMMEDIATELY AFTER this step.

- [ ] **Step 2: Add the macOS validation step**

Insert this new step right after the macOS build step:

```yaml
      - name: Validate macOS artifacts
        if: runner.os == 'macOS'
        shell: bash
        run: |
          set -euo pipefail
          APP="$(find dist -maxdepth 3 -name 'ClaudeTerm.app' -type d | head -1)"
          if [ -z "$APP" ]; then
            echo "::error::No .app bundle found in dist/"
            exit 1
          fi
          echo "Validating $APP"

          echo "→ codesign --verify --deep --strict"
          codesign --verify --deep --strict --verbose=2 "$APP"

          echo "→ spctl --assess (Gatekeeper check)"
          spctl --assess --type execute --verbose=2 "$APP"

          echo "→ latest-mac.yml references exist"
          python3 - <<'PY'
          import yaml, os, sys
          meta = yaml.safe_load(open('dist/latest-mac.yml'))
          for entry in meta.get('files', []):
              path = os.path.join('dist', entry['url'])
              if not os.path.exists(path):
                  sys.exit(f"latest-mac.yml references {entry['url']} but file does not exist on disk")
          print(f"latest-mac.yml OK: {len(meta.get('files', []))} artifacts")
          PY
```

- [ ] **Step 3: Verify the YAML still parses**

Run:
```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/release.yml'))" && echo OK
```

Expected: `OK`.

If it fails, the most likely culprit is indentation on the embedded Python heredoc. GitHub Actions' YAML parser is strict; every line inside the heredoc must start at column 0 (no leading spaces), and the opening/closing `PY` delimiters must also be at column 0. The `run:` block uses the `|` literal-scalar marker, so lines are preserved verbatim.

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/release.yml
git commit -m "ci(release): validate macOS signing, notarization, and update metadata"
```

---

## Task 3: Add Windows release artifact validation

**Files:**
- Modify: `.github/workflows/release.yml`

- [ ] **Step 1: Find the Windows build step**

In `.github/workflows/release.yml`, locate:

```yaml
      - name: Build and publish (Windows)
        if: runner.os == 'Windows'
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: npx electron-builder --win --publish always
```

The validation step goes IMMEDIATELY AFTER this step.

- [ ] **Step 2: Add the Windows validation step**

Insert this new step right after the Windows build step. Note the `shell: pwsh` — PowerShell is the default on Windows runners but we declare it explicitly for clarity:

```yaml
      - name: Validate Windows artifacts
        if: runner.os == 'Windows'
        shell: pwsh
        run: |
          $ErrorActionPreference = 'Stop'
          $exe = Get-ChildItem -Path dist -Filter "ClaudeTerm*Setup*.exe" | Select-Object -First 1
          if (-not $exe) { throw "No NSIS installer found in dist/" }
          if ($exe.Length -lt 50MB) {
            throw "NSIS installer suspiciously small: $($exe.Length) bytes"
          }
          Write-Host "→ NSIS installer OK: $($exe.Name) ($([int]($exe.Length / 1MB)) MB)"

          Write-Host "→ latest.yml references exist"
          python - <<'PY'
          import yaml, os, sys
          meta = yaml.safe_load(open('dist/latest.yml'))
          for entry in meta.get('files', []):
              path = os.path.join('dist', entry['url'])
              if not os.path.exists(path):
                  sys.exit(f"latest.yml references {entry['url']} but file does not exist on disk")
          print(f"latest.yml OK: {len(meta.get('files', []))} artifacts")
          PY
```

Note: on Windows runners the Python interpreter is named `python` (not `python3`). The `python - <<'PY'` heredoc syntax works under PowerShell because PowerShell passes the multi-line string to stdin.

If the heredoc form gives issues on Windows PowerShell, the fallback is to write the Python to a temp file and execute it:

```powershell
@'
import yaml, os, sys
...
'@ | python -
```

Use the heredoc form first; only fall back if it doesn't work.

- [ ] **Step 3: Verify the YAML parses**

Run:
```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/release.yml'))" && echo OK
```

Expected: `OK`.

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/release.yml
git commit -m "ci(release): validate Windows installer and update metadata"
```

---

## Task 4: Add Linux release artifact validation

**Files:**
- Modify: `.github/workflows/release.yml`

- [ ] **Step 1: Find the Linux build step**

In `.github/workflows/release.yml`, locate:

```yaml
      - name: Build and publish (Linux)
        if: runner.os == 'Linux'
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: npx electron-builder --linux --publish always
```

The validation step goes IMMEDIATELY AFTER this step (which is at the bottom of the file).

- [ ] **Step 2: Add the Linux validation step**

Insert at the bottom of the job:

```yaml
      - name: Validate Linux artifacts
        if: runner.os == 'Linux'
        shell: bash
        run: |
          set -euo pipefail
          APPIMAGE="$(find dist -maxdepth 2 -name 'ClaudeTerm-*.AppImage' | head -1)"
          if [ -z "$APPIMAGE" ]; then
            echo "::error::No .AppImage found in dist/"
            exit 1
          fi
          if [ ! -x "$APPIMAGE" ]; then
            echo "::error::AppImage is not executable: $APPIMAGE"
            exit 1
          fi
          echo "→ AppImage OK: $APPIMAGE"

          echo "→ latest-linux.yml references exist"
          python3 - <<'PY'
          import yaml, os, sys
          meta = yaml.safe_load(open('dist/latest-linux.yml'))
          for entry in meta.get('files', []):
              path = os.path.join('dist', entry['url'])
              if not os.path.exists(path):
                  sys.exit(f"latest-linux.yml references {entry['url']} but file does not exist on disk")
          print(f"latest-linux.yml OK: {len(meta.get('files', []))} artifacts")
          PY
```

- [ ] **Step 3: Verify the YAML parses AND the overall structure is intact**

Run:
```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/release.yml'))" && echo OK
```

Expected: `OK`.

Then verify all six conditional steps (three build, three validate) exist with correct `if:` guards:

```bash
grep -E "^\s+(name|if):" .github/workflows/release.yml | grep -E "(Build|Validate|runner.os)"
```

Expected output includes these pairs:
```
- name: Build, sign, notarize, publish (macOS)
  if: runner.os == 'macOS'
- name: Validate macOS artifacts
  if: runner.os == 'macOS'
- name: Build and publish (Windows)
  if: runner.os == 'Windows'
- name: Validate Windows artifacts
  if: runner.os == 'Windows'
- name: Build and publish (Linux)
  if: runner.os == 'Linux'
- name: Validate Linux artifacts
  if: runner.os == 'Linux'
```

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/release.yml
git commit -m "ci(release): validate Linux AppImage and update metadata"
```

---

## Task 5: Smoke-test that the workflows still load cleanly

**Files:**
- None modified. This task is verification only.

- [ ] **Step 1: Parse both workflow files again, end-to-end**

After all three validation steps have been added, re-verify both workflow files parse cleanly:

```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))" && echo "ci.yml OK"
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/release.yml'))" && echo "release.yml OK"
python3 -c "import yaml; yaml.safe_load(open('.github/dependabot.yml'))" && echo "dependabot.yml OK"
```

Expected: three "OK" lines, exit code 0.

- [ ] **Step 2: Dry-run the existing unit tests**

Running the pre-existing unit tests confirms we haven't disturbed anything in the broader repo:

```bash
npm run test:unit
```

Expected: `32 passed (32)` or better. No new tests are added by this feature.

- [ ] **Step 3: Confirm git log shape**

```bash
git log --oneline -5
```

Expected: five commits in this order (top to bottom, newest first):
1. `ci(release): validate Linux AppImage and update metadata`
2. `ci(release): validate Windows installer and update metadata`
3. `ci(release): validate macOS signing, notarization, and update metadata`
4. `ci: add dependabot for github-actions and npm weekly bumps`
5. (whatever was the prior HEAD before this plan started)

- [ ] **Step 4: No commit for this task**

Task 5 is verification only — no files modified, so no commit. Proceed to final push decision.

---

## After all tasks: push decision

The tasks above produce four commits on your current branch. Push decision is the user's, not the plan's. When the user says to push, simply:

```bash
git push
```

The new `.github/dependabot.yml` will be picked up by GitHub within a few minutes of the push — no other activation step needed. The first Dependabot PRs arrive the following Monday.

The new release.yml validation steps will run automatically on the next `v*` tag push.

---

## Self-Review (plan author)

**Spec coverage:**
- §3 (Dependabot) → Task 1.
- §4.1 (where checks run) → Tasks 2–4 each place their validation immediately after the corresponding build step.
- §4.2 macOS checks (codesign, spctl, YAML existence) → Task 2.
- §4.2 Windows checks (size, YAML existence) → Task 3.
- §4.2 Linux checks (executable bit, YAML existence) → Task 4.
- §4.3 design decisions (Python for YAML, `--deep --strict`, `--type execute`) → implemented in Tasks 2–4 code.
- §4.4 failure behavior (fail job, manual draft cleanup) → inherent in step exit codes and matrix `fail-fast: true`.
- §5 files touched → matches the "File Structure" block above.
- §6 testing strategy (not unit-testable) → Task 5 is the extent of automated verification.
- §7 open questions → none.
- §8 follow-ups → noted in the plan's future-work section but not implemented.

**Placeholder scan:** no TBD/TODO/similar-to-Task-N. All YAML blocks are complete copy-paste-ready text. All verification commands have expected output.

**Type/shell consistency:** bash uses `set -euo pipefail` and `|| exit 1` heredocs (macOS, Linux). PowerShell uses `$ErrorActionPreference = 'Stop'` and `throw` (Windows). Python interpreter is `python3` on macOS/Linux and `python` on Windows — the plan calls this out explicitly in Task 3 Step 2. Heredoc delimiter `PY` is consistent across all three platforms.

**File path consistency:** `dist/latest-mac.yml` / `dist/latest.yml` / `dist/latest-linux.yml` match electron-builder's documented output naming for the `github` provider. `.app` / `*Setup*.exe` / `*.AppImage` naming matches the electron-builder defaults (no `productFilename` override in `package.json`).

No gaps.
