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
  on(event: string, listener: (...args: unknown[]) => void): this
  off(event: string, listener: (...args: unknown[]) => void): this
  emit(event: string, ...args: unknown[]): boolean
  checkForUpdates(): Promise<unknown>
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void
}

export interface ReadinessProvider {
  getActiveContainerCount(): number
  getActiveTerminalCount(): number
}
