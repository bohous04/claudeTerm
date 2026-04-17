import type {
  AutoUpdaterLike,
  ReadinessProvider,
  UpdateStage,
  UpdaterReadiness,
  UpdaterState
} from './updater-types'

export type InstallResult =
  | { ok: true }
  | { error: 'not-downloaded' }
  | { confirmNeeded: { containers: number; terminals: number } }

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

  stopScheduler(): void {
    if (this.firstCheckTimer) {
      clearTimeout(this.firstCheckTimer)
      this.firstCheckTimer = null
    }
    if (this.checkTimer) {
      clearInterval(this.checkTimer)
      this.checkTimer = null
    }
  }

  dispose(): void {
    this.stopScheduler()
  }

  testEmit(event: string, payload?: unknown): void {
    if (process.env.UPDATER_TEST_MODE !== '1') {
      throw new Error('testEmit is gated by UPDATER_TEST_MODE')
    }
    this.autoUpdater.emit(event, payload)
  }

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

  private setState(next: UpdaterState): void {
    this.state = next
    this.broadcast(next)
  }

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

  private parseUpdateInfo(info: unknown): { version: string; releaseNotes: string; releaseDate: string } {
    const i = info as { version?: string; releaseNotes?: string; releaseDate?: string }
    return {
      version: i.version ?? 'unknown',
      releaseNotes: typeof i.releaseNotes === 'string' ? i.releaseNotes : '',
      releaseDate: i.releaseDate ?? ''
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
      this.setState({ kind: 'available', ...this.parseUpdateInfo(info) })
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
      this.setState({ kind: 'downloaded', ...this.parseUpdateInfo(info) })
    })

    this.autoUpdater.on('error', (err: unknown) => {
      const message =
        err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unknown update error'
      this.setState({ kind: 'error', message, stage: this.lastNonErrorStage() })
    })
  }
}
