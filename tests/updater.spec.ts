import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import path from 'node:path'

const MAIN = path.join(__dirname, '..', 'out', 'main', 'index.js')

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: [MAIN],
    env: { ...process.env, UPDATER_TEST_MODE: '1' }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

/**
 * Trigger an updater event on the service by calling the registered
 * ipcMain handle for updater:__test_emit directly.
 * (electron-vite bundles the main process into a single index.js, so
 * require('./ipc-handlers') is not available from app.evaluate; instead
 * we reach through ipcMain._invokeHandlers which IS accessible.)
 */
async function emit(app: ElectronApplication, event: string, payload?: unknown) {
  await app.evaluate((elec: any, args) => {
    const h = elec.ipcMain._invokeHandlers.get('updater:__test_emit')
    if (!h) throw new Error('updater:__test_emit handler not found')
    h(null, args.event, args.payload)
  }, { event, payload })
}

test.describe('Updater surfaces', () => {
  test('downloaded state shows toast and status-bar badge', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9',
        releaseNotes: '### Test release\n- Hello',
        releaseDate: '2026-04-17T00:00:00Z'
      })

      const toast = page.locator('.update-toast')
      await expect(toast).toBeVisible()
      await expect(toast).toContainText('ClaudeTerm 9.9.9 is ready to install.')

      const pill = page.locator('.statusbar-update-pill')
      await expect(pill).toBeVisible()
      await expect(pill).toContainText('Update ready')
    } finally {
      await app.close()
    }
  })

  test('"Update later" dismisses toast but leaves pill', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9', releaseNotes: '', releaseDate: ''
      })
      await expect(page.locator('.update-toast')).toBeVisible()
      await page.locator('.update-toast-secondary').click()
      await expect(page.locator('.update-toast')).toHaveCount(0)
      await expect(page.locator('.statusbar-update-pill')).toBeVisible()
    } finally {
      await app.close()
    }
  })

  test('install with no active work triggers installAndRestart', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9', releaseNotes: '', releaseDate: ''
      })

      // Replace the installAndRestart handler before clicking so we can
      // intercept the call and prevent quitAndInstall from quitting the test app.
      await app.evaluate((elec: any) => {
        ;(globalThis as any).__qAndI = 0
        elec.ipcMain._invokeHandlers.set('updater:installAndRestart', () => {
          ;(globalThis as any).__qAndI++
          return { ok: true }
        })
      })

      await page.locator('.update-toast-primary').click()

      const called = await app.evaluate(() => (globalThis as any).__qAndI as number)
      expect(called).toBe(1)
    } finally {
      await app.close()
    }
  })

  test('install with active containers shows confirm modal with counts', async () => {
    const { app, page } = await launch()
    try {
      await emit(app, 'update-downloaded', {
        version: '9.9.9', releaseNotes: '', releaseDate: ''
      })

      // Stub installAndRestart to return confirmNeeded without needing real containers.
      await app.evaluate((elec: any) => {
        elec.ipcMain._invokeHandlers.set('updater:installAndRestart', () => ({
          confirmNeeded: { containers: 2, terminals: 0 }
        }))
      })

      await page.locator('.update-toast-primary').click()

      const modal = page.locator('.install-confirm-modal')
      await expect(modal).toBeVisible()
      await expect(modal).toContainText('2 containers running')
    } finally {
      await app.close()
    }
  })

  test('error event sets error state in the service', async () => {
    const { app } = await launch()
    try {
      await emit(app, 'error', new Error('network down'))

      const state = await app.evaluate((elec: any) => {
        const h = elec.ipcMain._invokeHandlers.get('updater:getState')
        return h ? h(null) : null
      })

      expect(state.kind).toBe('error')
      expect(state.message).toContain('network')
    } finally {
      await app.close()
    }
  })
})
