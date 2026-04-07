/**
 * E2E tests for container terminal tab behavior.
 * Uses Playwright's Electron integration to launch the app and interact with it.
 */
import { test, expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import path from 'path'

const APP_PATH = path.resolve(__dirname, '..')

async function launchApp() {
  const electronApp = await electron.launch({
    args: [path.join(APP_PATH, 'out/main/index.js')],
    cwd: APP_PATH,
  })
  const window = await electronApp.firstWindow()
  await window.waitForLoadState('domcontentloaded')
  await window.waitForTimeout(2000)
  return { electronApp, window }
}

async function clickContainersIcon(window: Awaited<ReturnType<typeof launchApp>>['window']) {
  // Containers is the 4th activity bar icon
  await window.locator('.activity-icon').nth(3).click()
  await window.waitForTimeout(500)
}

async function clickFirstRunningContainer(window: Awaited<ReturnType<typeof launchApp>>['window']) {
  const running = window.locator('.containers-item .containers-item-state:text("running")')
  const count = await running.count()
  if (count === 0) return false
  await running.first().locator('..').locator('..').click()
  await window.waitForTimeout(1500)
  return true
}

test.describe('Container tab focus', () => {
  test('clicking a running container focuses existing terminal, not creates new', async () => {
    const { electronApp, window } = await launchApp()

    await clickContainersIcon(window)
    if (!await clickFirstRunningContainer(window)) {
      console.log('No running containers found — skipping.')
      await electronApp.close()
      return
    }

    const tabCountBefore = await window.locator('.dock-tab').count()
    console.log(`Tabs after first click: ${tabCountBefore}`)

    const activeTab = window.locator('.dock-tab.active')
    const tabName = await activeTab.locator('.dock-tab-name').textContent()
    console.log(`Active tab name: ${tabName}`)
    expect(tabName).toMatch(/1$/)

    // Second click — re-open containers panel, click same container
    await clickContainersIcon(window)
    await clickFirstRunningContainer(window)

    const tabCountAfter = await window.locator('.dock-tab').count()
    console.log(`Tabs after second click: ${tabCountAfter}`)
    expect(tabCountAfter).toBe(tabCountBefore)

    // Third click
    await clickContainersIcon(window)
    await clickFirstRunningContainer(window)

    const tabCountThird = await window.locator('.dock-tab').count()
    console.log(`Tabs after third click: ${tabCountThird}`)
    expect(tabCountThird).toBe(tabCountBefore)

    await electronApp.close()
  })
})
