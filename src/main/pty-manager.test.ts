import { describe, it, expect } from 'vitest'
import { PtyManager } from './pty-manager'

describe('PtyManager.getActiveTerminalCount', () => {
  it('returns 0 when no sessions exist', () => {
    const m = new PtyManager()
    expect(m.getActiveTerminalCount()).toBe(0)
  })

  it('returns the number of tracked sessions', () => {
    const m = new PtyManager()
    // @ts-expect-error — inject fake sessions
    m.sessions.set('t1', { pty: {}, onDataDisposable: { dispose: () => {} } })
    // @ts-expect-error
    m.sessions.set('t2', { pty: {}, onDataDisposable: { dispose: () => {} } })
    expect(m.getActiveTerminalCount()).toBe(2)
  })
})
