import { ipcMain, BrowserWindow } from 'electron'
import { PtyManager } from './pty-manager'

const ptyManager = new PtyManager()

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  ipcMain.handle('terminal:create', (_, id: string, cols: number, rows: number, cwd?: string) => {
    ptyManager.create(
      id,
      cols,
      rows,
      cwd,
      (data) => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal:data', id, data)
        }
      },
      (exitCode) => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal:exit', id, exitCode)
        }
      }
    )
  })

  ipcMain.on('terminal:write', (_, id: string, data: string) => {
    ptyManager.write(id, data)
  })

  ipcMain.on('terminal:resize', (_, id: string, cols: number, rows: number) => {
    ptyManager.resize(id, cols, rows)
  })

  ipcMain.handle('terminal:destroy', (_, id: string) => {
    ptyManager.destroy(id)
  })

  ipcMain.on('window:minimize', () => {
    mainWindow.minimize()
  })

  ipcMain.on('window:maximize', () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize()
    } else {
      mainWindow.maximize()
    }
  })

  ipcMain.on('window:close', () => {
    mainWindow.close()
  })

  ipcMain.handle('window:isMaximized', () => {
    return mainWindow.isMaximized()
  })

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximizeChange', true)
  })

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximizeChange', false)
  })

  mainWindow.on('closed', () => {
    ptyManager.destroyAll()
  })
}

export { ptyManager }
