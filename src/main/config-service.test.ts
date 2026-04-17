import { describe, it, expect } from 'vitest'
import { ConfigService } from './config-service'

describe('ConfigService defaults', () => {
  it('defaults updaterAutoCheckEnabled to true', () => {
    const c = new ConfigService()
    const defaults = c.getDefaults()
    expect(defaults.updaterAutoCheckEnabled).toBe(true)
  })

  it('defaults updaterChannel to "stable"', () => {
    const c = new ConfigService()
    const defaults = c.getDefaults()
    expect(defaults.updaterChannel).toBe('stable')
  })
})
