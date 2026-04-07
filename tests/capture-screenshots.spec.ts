/**
 * Capture screenshots of the app for the landing page.
 * Run: npx playwright test tests/capture-screenshots.spec.ts
 */
import { test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import path from 'path'
import fs from 'fs'

const APP_PATH = path.resolve(__dirname, '..')
const SCREENSHOT_DIR = path.join(APP_PATH, 'landing-page', 'screenshots')

async function launchApp() {
  const electronApp = await electron.launch({
    args: [path.join(APP_PATH, 'out/main/index.js')],
    cwd: APP_PATH,
  })
  const window = await electronApp.firstWindow()
  await window.waitForLoadState('domcontentloaded')
  // Wait for the app to fully render
  await window.waitForTimeout(3000)
  return { electronApp, window }
}

test.describe('Landing page screenshots', () => {
  test.beforeAll(() => {
    if (!fs.existsSync(SCREENSHOT_DIR)) {
      fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
    }
  })

  test('capture welcome screen', async () => {
    const { electronApp, window } = await launchApp()

    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-welcome.png'),
      type: 'png',
    })

    await electronApp.close()
  })

  test('capture full app with all panels', async () => {
    const { electronApp, window } = await launchApp()

    // Open first recent project
    const recentProject = window.locator('.welcome-recent-item').first()
    await recentProject.waitFor({ state: 'visible', timeout: 5000 })
    await recentProject.click()
    await window.waitForTimeout(3000)

    // The app re-shows docker prompt when no container is running.
    // Take a screenshot of it as a feature, then hide it via CSS for panel shots.

    // Screenshot: Docker prompt (this is a feature!)
    await window.waitForSelector('.docker-prompt-overlay', { timeout: 5000 }).catch(() => {})
    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '08-docker-prompt.png'),
      type: 'png',
    })

    // Hide the docker prompt overlay so we can screenshot the panels behind it
    await window.evaluate(() => {
      const overlay = document.querySelector('.docker-prompt-overlay') as HTMLElement
      if (overlay) overlay.style.display = 'none'
    })
    await window.waitForTimeout(500)

    // Screenshot: full app layout with terminal
    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-full-app.png'),
      type: 'png',
    })

    // Click file explorer icon in activity bar (2nd icon)
    const filesButton = window.locator('.activity-icon').nth(1)
    await filesButton.click()
    await window.waitForTimeout(1500)

    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-file-explorer.png'),
      type: 'png',
    })

    // Click git icon in activity bar (3rd icon)
    const gitButton = window.locator('.activity-icon').nth(2)
    await gitButton.click()
    await window.waitForTimeout(1500)

    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-git-panel.png'),
      type: 'png',
    })

    // Click containers icon (4th icon)
    const containersButton = window.locator('.activity-icon').nth(3)
    await containersButton.click()
    await window.waitForTimeout(1500)

    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-containers.png'),
      type: 'png',
    })

    // Click CC Sessions icon (5th icon)
    const ccSessionsButton = window.locator('.activity-icon').nth(4)
    await ccSessionsButton.click()
    await window.waitForTimeout(1500)

    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-cc-sessions.png'),
      type: 'png',
    })

    // Click Skills/MCPs icon (6th icon)
    const skillsButton = window.locator('.activity-icon').nth(5)
    await skillsButton.click()
    await window.waitForTimeout(1500)

    await window.screenshot({
      path: path.join(SCREENSHOT_DIR, '07-skills-sync.png'),
      type: 'png',
    })

    await electronApp.close()
  })
})
