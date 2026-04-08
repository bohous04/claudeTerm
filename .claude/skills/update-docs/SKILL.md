---
name: update-docs
description: Scan the codebase and update the documentation site (docs-site/index.html) to reflect the current state. Use when features, shortcuts, config options, IPC methods, or architecture have changed. Triggers on "update docs", "sync docs", "refresh docs".
---

# Update Docs

Scan the codebase and update `docs-site/index.html` to match the current state of the project.

## What to Extract

For each documentation page, scan the specified source files and update the corresponding section in the `pages` object inside `docs-site/index.html`.

### 1. Keyboard Shortcuts (`shortcuts` page)

**Scan:** `src/renderer/App.tsx`, `src/renderer/components/dock/DockLayout.tsx`, `src/renderer/components/git/GitPanel.tsx`, `src/renderer/components/editor/MarkdownEditor.tsx`

**Look for:** `addEventListener('keydown'`, `onKeyDown`, `useCallback` handlers checking `e.key` or `e.code`, any `metaKey`/`ctrlKey` combinations.

**Update:** The shortcuts tables in the `shortcuts` page.

### 2. Configuration (`config` page)

**Scan:** `src/main/config-service.ts`, `src/preload/types.ts` (AppConfig interface)

**Look for:** The `AppConfig` type/interface definition and the `DEFAULT_CONFIG` object.

**Update:** The configuration options table — add new keys, remove deleted ones, update defaults.

### 3. IPC API (`api` page)

**Scan:** `src/preload/types.ts`

**Look for:** All interfaces that define the `ElectronAPI` shape — each namespace (terminal, window, clipboard, file, git, repo, config, sync, container, cleanup, worktree) and their method signatures.

**Update:** The IPC namespaces table — add new namespaces/methods, remove deleted ones.

### 4. Dev Containers (`containers` page)

**Scan:** `src/main/container-manager.ts`

**Look for:** Language detection logic (file existence checks → image mappings), post-create commands, port forwarding defaults.

**Update:** The language auto-detection table and container setup steps.

### 5. Git Features (`git` page)

**Scan:** `src/main/git-service.ts`, `src/renderer/components/git/GitPanel.tsx`

**Look for:** Supported git operations (methods in GitService), file status types, UI features.

**Update:** The operations list, status badges table, and feature descriptions.

### 6. CC Sessions (`sessions` page)

**Scan:** `src/main/worktree-manager.ts`, `src/preload/types.ts` (WorktreeSession type)

**Look for:** Session lifecycle methods, resolution actions, session status types.

**Update:** The lifecycle steps and resolution options table.

### 7. Skills & MCP Sync (`sync` page)

**Scan:** `src/main/sync-service.ts`

**Look for:** Sync directory structure, supported item types, sync operations.

**Update:** The directory structure, operations list, and setup instructions.

### 8. Architecture (`architecture` page)

**Scan:** `src/main/`, `src/renderer/stores/`, `src/renderer/App.tsx`

**Look for:** Service classes in main process, Zustand stores, app flow logic.

**Update:** The process model diagram, stores table, and app flow description.

### 9. Overview (`overview` page)

**Scan:** `package.json`

**Look for:** Dependencies and their versions (Electron, React, xterm.js, etc.)

**Update:** The tech stack table with current versions.

## How to Update

1. **Read the current `docs-site/index.html`** — understand the existing `pages` object structure.
2. **Scan each source file listed above** — extract the current state.
3. **Compare with existing docs** — identify what's new, changed, or removed.
4. **Edit `docs-site/index.html`** — update only the `pages` object entries that changed. Use the Edit tool to make targeted changes to specific page bodies.
5. **Preserve formatting** — keep the same HTML structure (h1, h2, h3, table, pre/code, ul/li, blockquote) used in existing pages.
6. **Report changes** — tell the user what was updated.

## Rules

- Do NOT rewrite pages that haven't changed.
- Do NOT add speculative documentation — only document what exists in code.
- Do NOT change the page structure, sidebar navigation, or CSS.
- Do NOT remove pages. Only update content within existing page bodies or add new pages if a major new feature was added.
- Keep descriptions concise — one sentence per feature, code examples over prose.
- Use `<kbd>` tags for keyboard shortcuts, `<code>` for inline code, `<pre><code>` for blocks.
