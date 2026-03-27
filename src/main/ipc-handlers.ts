import { ipcMain, BrowserWindow, dialog } from 'electron'
import { PtyManager } from './pty-manager'
import { FileService } from './file-service'
import { GitService } from './git-service'
import { RepoManager } from './repo-manager'

const ptyManager = new PtyManager()
const fileService = new FileService()
const gitService = new GitService()
const repoManager = new RepoManager()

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

  // File handlers
  ipcMain.handle('file:readDir', (_, dirPath: string) => {
    return fileService.readDir(dirPath)
  })

  ipcMain.handle('file:readFile', (_, filePath: string) => {
    return fileService.readFile(filePath)
  })

  ipcMain.handle('file:writeFile', (_, filePath: string, content: string) => {
    return fileService.writeFile(filePath, content)
  })

  ipcMain.handle('file:createFile', (_, filePath: string) => {
    return fileService.createFile(filePath)
  })

  ipcMain.handle('file:createDir', (_, dirPath: string) => {
    return fileService.createDir(dirPath)
  })

  ipcMain.handle('file:delete', (_, targetPath: string) => {
    return fileService.delete(targetPath)
  })

  ipcMain.handle('file:rename', (_, oldPath: string, newPath: string) => {
    return fileService.rename(oldPath, newPath)
  })

  ipcMain.handle('file:openFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return result.filePaths[0]
  })

  ipcMain.handle('file:watch', (_, dirPath: string) => {
    fileService.watch(dirPath, (event, filePath) => {
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('file:changed', event, filePath)
      }
    })
  })

  ipcMain.handle('file:unwatch', (_, dirPath: string) => {
    fileService.unwatch(dirPath)
  })

  // Git handlers
  ipcMain.handle('git:isRepo', (_, cwd: string) => {
    return gitService.isGitRepo(cwd)
  })

  ipcMain.handle('git:status', (_, cwd: string) => {
    return gitService.getStatus(cwd)
  })

  ipcMain.handle('git:diff', (_, cwd: string, filePath: string, staged: boolean) => {
    return gitService.getDiff(cwd, filePath, staged)
  })

  ipcMain.handle('git:stage', (_, cwd: string, filePath: string) => {
    return gitService.stage(cwd, filePath)
  })

  ipcMain.handle('git:unstage', (_, cwd: string, filePath: string) => {
    return gitService.unstage(cwd, filePath)
  })

  ipcMain.handle('git:commit', (_, cwd: string, message: string) => {
    return gitService.commit(cwd, message)
  })

  ipcMain.handle('git:branch', (_, cwd: string) => {
    return gitService.getBranch(cwd)
  })

  // Repo handlers
  ipcMain.handle('repo:fetchGitHub', (_, token: string) => {
    return repoManager.fetchGitHubRepos(token)
  })

  ipcMain.handle('repo:getLocal', () => {
    return repoManager.getLocalRepos()
  })

  ipcMain.handle('repo:clone', (_, cloneUrl: string, name: string) => {
    return repoManager.cloneRepo(cloneUrl, name)
  })

  ipcMain.handle('repo:delete', (_, localPath: string) => {
    return repoManager.deleteRepo(localPath)
  })

  ipcMain.handle('repo:updateLastUsed', (_, repoPath: string) => {
    return repoManager.updateLastUsed(repoPath)
  })

  ipcMain.handle('repo:getReposDir', () => {
    return repoManager.getReposDir()
  })

  ipcMain.handle('repo:openInExternal', (_, localPath: string, editor: 'vscode' | 'cursor') => {
    return repoManager.openInExternal(localPath, editor)
  })

  mainWindow.on('closed', () => {
    ptyManager.destroyAll()
    fileService.unwatchAll()
  })
}

export { ptyManager }
