import { describe, it, expect } from 'vitest'
import { ContainerManager } from './container-manager'

describe('ContainerManager.getActiveContainerCount', () => {
  it('returns 0 when no containers are tracked', () => {
    const m = new ContainerManager()
    expect(m.getActiveContainerCount()).toBe(0)
  })

  it('counts only running containers, not stopped/starting/error', () => {
    const m = new ContainerManager()
    // @ts-expect-error — hit the private map directly to avoid spinning docker
    m.statuses.set('/a', { state: 'running', containerId: 'a', error: null, ports: [] })
    // @ts-expect-error
    m.statuses.set('/b', { state: 'starting', containerId: null, error: null, ports: [] })
    // @ts-expect-error
    m.statuses.set('/c', { state: 'stopped', containerId: null, error: null, ports: [] })
    // @ts-expect-error
    m.statuses.set('/d', { state: 'running', containerId: 'd', error: null, ports: [] })

    expect(m.getActiveContainerCount()).toBe(2)
  })
})
