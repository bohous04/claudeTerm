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
