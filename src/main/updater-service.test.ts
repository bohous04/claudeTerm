import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EventEmitter } from 'events'
import { UpdaterService } from './updater-service'
import type { AutoUpdaterLike, ReadinessProvider, UpdaterState } from './updater-types'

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

describe('UpdaterService event mapping', () => {
  let fake: FakeAutoUpdater
  let broadcasts: UpdaterState[]
  let svc: UpdaterService

  beforeEach(() => {
    fake = new FakeAutoUpdater()
    broadcasts = []
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness: fakeReadiness,
      broadcast: (s) => broadcasts.push(s)
    })
  })

  it('checking-for-update → state = checking', () => {
    fake.emit('checking-for-update')
    expect(svc.getState()).toEqual({ kind: 'checking' })
  })

  it('update-not-available → state = up-to-date', () => {
    const before = Date.now()
    fake.emit('update-not-available', { version: '0.2.0' })
    const s = svc.getState()
    expect(s.kind).toBe('up-to-date')
    if (s.kind === 'up-to-date') {
      expect(s.checkedAt).toBeGreaterThanOrEqual(before)
    }
  })

  it('update-available → state = available with version + notes', () => {
    fake.emit('update-available', {
      version: '0.3.0',
      releaseNotes: 'shiny new features',
      releaseDate: '2026-04-17T00:00:00Z'
    })
    expect(svc.getState()).toEqual({
      kind: 'available',
      version: '0.3.0',
      releaseNotes: 'shiny new features',
      releaseDate: '2026-04-17T00:00:00Z'
    })
  })

  it('download-progress → state = downloading with metrics', () => {
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    fake.emit('download-progress', {
      percent: 42.5,
      bytesPerSecond: 1_200_000,
      transferred: 5_242_880,
      total: 12_582_912
    })
    const s = svc.getState()
    expect(s.kind).toBe('downloading')
    if (s.kind === 'downloading') {
      expect(s.version).toBe('0.3.0')
      expect(s.percent).toBe(42.5)
      expect(s.bytesPerSecond).toBe(1_200_000)
    }
  })

  it('update-downloaded → state = downloaded', () => {
    fake.emit('update-available', {
      version: '0.3.0',
      releaseNotes: 'notes',
      releaseDate: '2026-04-17'
    })
    fake.emit('update-downloaded', {
      version: '0.3.0',
      releaseNotes: 'notes',
      releaseDate: '2026-04-17'
    })
    expect(svc.getState()).toEqual({
      kind: 'downloaded',
      version: '0.3.0',
      releaseNotes: 'notes',
      releaseDate: '2026-04-17'
    })
  })

  it('error during check → state = error with stage=check', () => {
    fake.emit('checking-for-update')
    fake.emit('error', new Error('boom'))
    const s = svc.getState()
    expect(s.kind).toBe('error')
    if (s.kind === 'error') {
      expect(s.message).toContain('boom')
      expect(s.stage).toBe('check')
    }
  })

  it('error while downloading → state = error with stage=download', () => {
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    fake.emit('download-progress', { percent: 10, bytesPerSecond: 1, transferred: 1, total: 10 })
    fake.emit('error', new Error('network'))
    const s = svc.getState()
    expect(s.kind).toBe('error')
    if (s.kind === 'error') expect(s.stage).toBe('download')
  })

  it('broadcasts every transition', () => {
    fake.emit('checking-for-update')
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    expect(broadcasts.map((b) => b.kind)).toEqual(['checking', 'available'])
  })
})

describe('UpdaterService.checkNow', () => {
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

  it('calls autoUpdater.checkForUpdates', async () => {
    await svc.checkNow()
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('debounces concurrent calls to a single in-flight check', async () => {
    let resolve!: () => void
    fake.checkForUpdates.mockReturnValue(new Promise((r) => { resolve = () => r(undefined) }))

    const a = svc.checkNow()
    const b = svc.checkNow()
    const c = svc.checkNow()

    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)

    resolve()
    await Promise.all([a, b, c])
  })

  it('no-ops while state is downloading', async () => {
    fake.emit('update-available', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    fake.emit('download-progress', { percent: 10, bytesPerSecond: 1, transferred: 1, total: 10 })
    await svc.checkNow()
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
  })

  it('no-ops while state is downloaded', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    await svc.checkNow()
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
  })

  it('maps a rejected checkForUpdates into an error state', async () => {
    fake.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
    await svc.checkNow()
    const s = svc.getState()
    expect(s.kind).toBe('error')
    if (s.kind === 'error') {
      expect(s.message).toContain('offline')
      expect(s.stage).toBe('check')
    }
  })
})

describe('UpdaterService scheduler', () => {
  let fake: FakeAutoUpdater
  let svc: UpdaterService

  beforeEach(() => {
    vi.useFakeTimers()
    fake = new FakeAutoUpdater()
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness: fakeReadiness,
      broadcast: () => {}
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('start() kicks off a check 10 seconds after called', async () => {
    svc.start()
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(9_999)
    expect(fake.checkForUpdates).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('re-checks every 4 hours after the first check', async () => {
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000)
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(3)
  })

  it('dispose() cancels scheduled checks', async () => {
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
    svc.dispose()
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('start() is idempotent (safe to call twice)', async () => {
    svc.start()
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('stopScheduler() is equivalent to dispose() for timer cleanup', async () => {
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
    svc.stopScheduler()
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('start() after stopScheduler() resumes scheduling', async () => {
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    svc.stopScheduler()
    svc.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(2)
  })
})

describe('UpdaterService.installAndRestart', () => {
  let fake: FakeAutoUpdater
  let readiness: ReadinessProvider & { containers: number; terminals: number }
  let svc: UpdaterService

  beforeEach(() => {
    fake = new FakeAutoUpdater()
    readiness = {
      containers: 0,
      terminals: 0,
      getActiveContainerCount() { return this.containers },
      getActiveTerminalCount() { return this.terminals }
    }
    svc = new UpdaterService({
      autoUpdater: fake,
      readiness,
      broadcast: () => {}
    })
  })

  it('returns an error if state is not downloaded', async () => {
    const res = await svc.installAndRestart(false)
    expect(res).toEqual({ error: 'not-downloaded' })
    expect(fake.quitAndInstall).not.toHaveBeenCalled()
  })

  it('returns confirmNeeded when force=false and work is active', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    readiness.containers = 2
    readiness.terminals = 3

    const res = await svc.installAndRestart(false)
    expect(res).toEqual({ confirmNeeded: { containers: 2, terminals: 3 } })
    expect(fake.quitAndInstall).not.toHaveBeenCalled()
  })

  it('quits and installs when force=false and no active work', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    const res = await svc.installAndRestart(false)
    expect(res).toEqual({ ok: true })
    expect(fake.quitAndInstall).toHaveBeenCalledWith(false, true)
  })

  it('quits and installs when force=true even with active work', async () => {
    fake.emit('update-downloaded', { version: '0.3.0', releaseNotes: '', releaseDate: '' })
    readiness.containers = 1
    readiness.terminals = 0

    const res = await svc.installAndRestart(true)
    expect(res).toEqual({ ok: true })
    expect(fake.quitAndInstall).toHaveBeenCalledWith(false, true)
  })
})
