export interface TerminalAPI {
  create: (id: string, cols: number, rows: number, cwd?: string, containerId?: string, containerCwd?: string) => Promise<void>
  write: (id: string, data: string) => void
  resize: (id: string, cols: number, rows: number) => void
  destroy: (id: string) => Promise<void>
  onData: (callback: (id: string, data: string) => void) => () => void
  onExit: (callback: (id: string, exitCode: number) => void) => () => void
  onCCDone: (callback: (id: string) => void) => () => void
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
  writeText: (text: string) => Promise<void>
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
  showInFolder: (filePath: string) => Promise<void>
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

export interface GitBranchInfo {
  name: string
  current: boolean
  remote: boolean
}

export interface GitAPI {
  isRepo: (cwd: string) => Promise<boolean>
  status: (cwd: string) => Promise<GitStatus>
  diff: (cwd: string, filePath: string, staged: boolean) => Promise<string>
  stage: (cwd: string, filePath: string) => Promise<void>
  unstage: (cwd: string, filePath: string) => Promise<void>
  commit: (cwd: string, message: string) => Promise<void>
  push: (cwd: string) => Promise<void>
  pull: (cwd: string) => Promise<void>
  discard: (cwd: string, filePath: string) => Promise<void>
  stageHunk: (cwd: string, patch: string) => Promise<void>
  discardHunk: (cwd: string, patch: string) => Promise<void>
  branch: (cwd: string) => Promise<string>
  listBranches: (cwd: string) => Promise<GitBranchInfo[]>
  checkout: (cwd: string, branch: string, create?: boolean) => Promise<void>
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

export interface SyncItem {
  name: string
  path: string
  type: 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin'
  source: 'local' | 'cloud' | 'both'
  lastModified: number
  conflicted: boolean
}

export interface LocalClaudeItem {
  name: string
  type: 'skill' | 'mcp' | 'hook' | 'plugin'
  path: string
}

export interface SyncAPI {
  init: (repoUrl: string) => Promise<void>
  pull: () => Promise<{ conflicts: string[] }>
  push: () => Promise<void>
  listCloud: () => Promise<SyncItem[]>
  listProject: (projectPath: string) => Promise<SyncItem[]>
  listLocal: () => Promise<LocalClaudeItem[]>
  fetchToProject: (projectPath: string) => Promise<void>
  pushItem: (projectPath: string, itemPath: string, type: 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin') => Promise<void>
  removeFromSync: (type: 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin', name: string) => Promise<void>
  pushAll: (projectPath: string) => Promise<void>
}

export interface AppConfig {
  cleanupThresholdDays: number
  maxRepoSizeGB: number
  githubAccounts: string[]
  syncRepoUrl: string
  autoSyncEnabled: boolean
  autoSyncIntervalMinutes: number
  defaultShell: string
  reposDirectory: string
  githubToken: string
  debugMode: boolean
  soundOnComplete: boolean
}

export interface ConfigAPI {
  load: () => Promise<AppConfig>
  save: (config: AppConfig) => Promise<void>
  get: (key: string) => Promise<any>
  set: (key: string, value: any) => Promise<void>
}

export interface ContainerStatus {
  state: 'stopped' | 'starting' | 'running' | 'error'
  containerId: string | null
  error: string | null
  ports: { container: number; host: number }[]
}

export interface DevcontainerConfig {
  image: string
  features: Record<string, boolean>
  forwardPorts: number[]
  postCreateCommand: string
  remoteEnv: Record<string, string>
  customizations?: {
    vscode?: {
      extensions?: string[]
    }
  }
}

export interface DockerStatus {
  running: boolean
  version: string | null
}

export interface ContainerItem {
  name: string
  type: 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin'
  subdir: string
}

export interface ContainerAPI {
  checkDocker: () => Promise<DockerStatus>
  startDocker: () => Promise<void>
  hasConfig: (projectPath: string) => Promise<boolean>
  readConfig: (projectPath: string) => Promise<DevcontainerConfig | null>
  writeConfig: (projectPath: string, config: DevcontainerConfig) => Promise<void>
  autoGenerate: (projectPath: string) => Promise<DevcontainerConfig>
  start: (projectPath: string) => Promise<string>
  stop: (projectPath: string) => Promise<void>
  status: (projectPath: string) => Promise<ContainerStatus>
  rebuild: (projectPath: string) => Promise<string>
  remove: (projectPath: string) => Promise<void>
  exec: (projectPath: string, command: string[]) => Promise<string>
  listContainerItems: (projectPath: string) => Promise<ContainerItem[]>
  listAll: () => Promise<{ projectLabel: string; projectPath: string; containerId: string; state: string }[]>
  pushSyncToContainer: (projectPath: string, syncSubdir: string, itemName: string) => Promise<void>
  removeFromContainer: (projectPath: string, subdir: string, itemName: string) => Promise<void>
  onLog: (callback: (projectPath: string, log: string) => void) => () => void
}

export interface CleanupCandidate {
  name: string
  localPath: string
  lastUsed: number
  daysSinceUse: number
  hasChanges: boolean
  changeSummary: string | null
  sizeGB: number
  skippedReason: string | null
}

export interface CleanupAPI {
  runCheck: () => Promise<CleanupCandidate[]>
  keep: (repoPath: string) => Promise<void>
  delete: (repoPath: string) => Promise<void>
  commitAndDelete: (repoPath: string) => Promise<void>
  snooze: (repoPath: string, days: number) => Promise<void>
  onNotify: (callback: (candidates: CleanupCandidate[]) => void) => void
}

export interface WorktreeSession {
  id: string
  name: string
  branch: string
  worktreePath: string
  projectPath: string
  containerId: string
  terminalId: string | null
  status: 'active' | 'dormant'
  createdAt: number
}

export interface ResolveResult {
  success: boolean
  conflicts?: string[]
}

export interface WorktreeAPI {
  list: (containerId: string, projectPath: string) => Promise<WorktreeSession[]>
  create: (containerId: string, projectPath: string, name: string) => Promise<WorktreeSession>
  resolve: (sessionId: string, action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep') => Promise<ResolveResult>
  remove: (sessionId: string) => Promise<void>
  setActive: (sessionId: string, terminalId: string) => void
  setDormant: (sessionId: string) => void
  getAheadCount: (containerId: string, projectPath: string, branch: string) => Promise<number>
  listProjects: () => Promise<{ projectPath: string; projectName: string; containerId: string }[]>
  onSessionRequest: (callback: (terminalId: string, pid: string) => void) => () => void
  onCCStart: (callback: (terminalId: string) => void) => () => void
  onCCStop: (callback: (terminalId: string) => void) => () => void
}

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

export interface ElectronAPI {
  terminal: TerminalAPI
  window: WindowAPI
  clipboard: ClipboardAPI
  file: FileAPI
  git: GitAPI
  repo: RepoAPI
  config: ConfigAPI
  sync: SyncAPI
  container: ContainerAPI
  cleanup: CleanupAPI
  worktree: WorktreeAPI
  updater: UpdaterAPI
}

declare global {
  interface Window {
    api: ElectronAPI
  }
}
