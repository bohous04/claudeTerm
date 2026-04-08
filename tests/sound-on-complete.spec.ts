/**
 * E2E test: sound plays when Claude Code finishes a task in a container.
 * Requires a running dev container.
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

test.describe('Sound on complete', () => {
  test('chime plays after Claude Code responds', async () => {
    test.setTimeout(120_000)

    const { electronApp, window } = await launchApp()

    // Collect console warnings (forwarded from renderer)
    const debugLines: string[] = []
    window.on('console', (msg) => {
      const text = msg.text()
      if (text.includes('[SOUND-DEBUG]') || text.includes('[TEST-SOUND]')) {
        debugLines.push(text)
      }
    })

    // Monkey-patch Audio.play so we can detect it without speakers
    await window.evaluate(() => {
      ;(window as any).__chimePlayCount = 0
      const origPlay = HTMLAudioElement.prototype.play
      HTMLAudioElement.prototype.play = function () {
        ;(window as any).__chimePlayCount++
        console.warn('[TEST-SOUND] Audio.play() called, count:', (window as any).__chimePlayCount)
        return origPlay.call(this)
      }
    })

    // Open containers panel (4th activity icon)
    await window.locator('.activity-icon').nth(3).click()
    await window.waitForTimeout(500)

    // Click first running container
    const running = window.locator('.containers-item .containers-item-state:text("running")')
    const count = await running.count()
    if (count === 0) {
      console.log('No running containers found — skipping.')
      await electronApp.close()
      return
    }
    await running.first().locator('..').locator('..').click()
    await window.waitForTimeout(2000)

    // Focus the terminal and type cc
    const terminalArea = window.locator('.terminal-container').first()
    await terminalArea.click()
    await window.waitForTimeout(500)

    await window.keyboard.type('cc', { delay: 50 })
    await window.keyboard.press('Enter')

    // Wait for Claude Code to boot
    console.log('Waiting for Claude Code to start...')
    await window.waitForTimeout(10_000)

    // Reset play count before sending prompt
    await window.evaluate(() => { (window as any).__chimePlayCount = 0 })

    // Send a simple prompt
    await window.keyboard.type('say hello', { delay: 30 })
    await window.keyboard.press('Enter')

    // Wait for response + 5s idle timer + buffer
    console.log('Waiting for Claude Code to respond...')
    await window.waitForTimeout(30_000)

    // Gather results — should be exactly 1 chime for this single prompt
    const playCount = await window.evaluate(() => (window as any).__chimePlayCount)
    console.log('=== RESULTS ===')
    console.log('Chime play count:', playCount)
    console.log('Debug lines:')
    for (const line of debugLines) {
      console.log('  ', line)
    }

    expect(playCount).toBe(1)

    // Exit Claude Code
    await window.keyboard.press('Escape')
    await window.waitForTimeout(1000)
    await window.keyboard.type('/exit', { delay: 30 })
    await window.keyboard.press('Enter')
    await window.waitForTimeout(2000)

    await electronApp.close()
  })
})
