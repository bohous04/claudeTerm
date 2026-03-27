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

export interface ClipboardAPI {
  readText: () => Promise<string>
  readImage: () => Promise<string | null>
}

export interface FileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number
  modified: number
}

export interface FileAPI {
  readDir: (dirPath: string) => Promise<FileEntry[]>
  readFile: (filePath: string) => Promise<string>
  writeFile: (filePath: string, content: string) => Promise<void>
  createFile: (filePath: string) => Promise<void>
  createDir: (dirPath: string) => Promise<void>
  delete: (targetPath: string) => Promise<void>
  rename: (oldPath: string, newPath: string) => Promise<void>
  openFolder: () => Promise<string | null>
  watch: (dirPath: string) => Promise<void>
  unwatch: (dirPath: string) => Promise<void>
  onFileChanged: (callback: (event: string, filePath: string) => void) => void
}

export interface GitFileChange {
  path: string
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
  staged: boolean
}

export interface GitStatus {
  branch: string
  changes: GitFileChange[]
  ahead: number
  behind: number
}

export interface GitAPI {
  isRepo: (cwd: string) => Promise<boolean>
  status: (cwd: string) => Promise<GitStatus>
  diff: (cwd: string, filePath: string, staged: boolean) => Promise<string>
  stage: (cwd: string, filePath: string) => Promise<void>
  unstage: (cwd: string, filePath: string) => Promise<void>
  commit: (cwd: string, message: string) => Promise<void>
  branch: (cwd: string) => Promise<string>
}

export interface RepoInfo {
  name: string
  fullName: string
  cloneUrl: string
  description: string
  language: string | null
  size: number
  isPrivate: boolean
  updatedAt: string
  localPath: string | null
  isCloned: boolean
  lastUsed: number | null
  hasLocalChanges: boolean
}

export interface RepoAPI {
  fetchGitHub: (token: string) => Promise<RepoInfo[]>
  getLocal: () => Promise<RepoInfo[]>
  clone: (cloneUrl: string, name: string) => Promise<string>
  delete: (localPath: string) => Promise<void>
  updateLastUsed: (repoPath: string) => Promise<void>
  getReposDir: () => Promise<string>
  openInExternal: (localPath: string, editor: 'vscode' | 'cursor') => Promise<void>
}

export interface ElectronAPI {
  terminal: TerminalAPI
  window: WindowAPI
  clipboard: ClipboardAPI
  file: FileAPI
  git: GitAPI
  repo: RepoAPI
}

declare global {
  interface Window {
    api: ElectronAPI
  }
}
