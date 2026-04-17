import { app, BrowserWindow, shell, nativeImage } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { registerIpcHandlers, containerManager, updaterService } from './ipc-handlers'

let mainWindow: BrowserWindow | null = null
let cleanupDone = false

function createWindow(): void {
  const iconPath =
    process.platform === 'win32'
      ? join(__dirname, '../../resources/icon.ico')
      : join(__dirname, '../../resources/icon.png')

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 12, y: 12 },
    backgroundColor: '#1a1a1a',
    icon: nativeImage.createFromPath(iconPath),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    console.log('[MAIN] Loading renderer URL:', process.env['ELECTRON_RENDERER_URL'])
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    const htmlPath = join(__dirname, '../renderer/index.html')
    console.log('[MAIN] Loading file:', htmlPath)
    mainWindow.loadFile(htmlPath)
  }

  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error('[MAIN] Failed to load:', code, desc)
  })

  mainWindow.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) { // warnings and errors
      console.log('[RENDERER]', message)
    }
  })

  registerIpcHandlers(mainWindow)
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', (event) => {
  if (cleanupDone) return
  event.preventDefault()
  updaterService.dispose()
  containerManager.stopAll()
    .catch((err) => console.error('[MAIN] stopAll failed during quit:', err))
    .finally(() => {
      cleanupDone = true
      app.exit(0)
    })
})
