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
    // Filled in by Task 9
  }
}
