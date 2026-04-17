import { app, ipcMain, BrowserWindow, dialog, clipboard, nativeImage, shell } from 'electron'
import http from 'http'
import log from 'electron-log'
import { autoUpdater } from 'electron-updater'
import { is } from '@electron-toolkit/utils'
import { PtyManager } from './pty-manager'
import { FileService } from './file-service'
import { GitService } from './git-service'
import { RepoManager } from './repo-manager'
import { ConfigService } from './config-service'
import { SyncService } from './sync-service'
import { ContainerManager } from './container-manager'
import { CleanupScheduler } from './cleanup-scheduler'
import { WorktreeManager } from './worktree-manager'
import { UpdaterService } from './updater-service'

const ptyManager = new PtyManager()
const fileService = new FileService()
const gitService = new GitService()
const repoManager = new RepoManager()
const configService = new ConfigService()
const syncService = new SyncService()
const containerManager = new ContainerManager()
const cleanupScheduler = new CleanupScheduler(repoManager, configService)
const worktreeManager = new WorktreeManager()

// electron-log sink for update events
log.transports.file.level = 'info'
autoUpdater.logger = log

let ipcHandlersMainWindow: BrowserWindow | null = null

export const updaterService = new UpdaterService({
  autoUpdater: autoUpdater as unknown as import('./updater-types').AutoUpdaterLike,
  readiness: {
    getActiveContainerCount: () => containerManager.getActiveContainerCount(),
    getActiveTerminalCount: () => ptyManager.getActiveTerminalCount()
  },
  broadcast: (state) => {
    if (ipcHandlersMainWindow && !ipcHandlersMainWindow.isDestroyed()) {
      ipcHandlersMainWindow.webContents.send('updater:state-change', state)
    }
  }
})

// Initialize repos dir from config
configService.load().then((cfg) => {
  if (cfg.reposDirectory) {
    repoManager.setReposDir(cfg.reposDirectory)
  }
}).catch(() => {})

// Lightweight HTTP server so container hooks can signal task completion instantly.
// Bound to 127.0.0.1: Docker Desktop's host.docker.internal forwards from host
// loopback, so there's no need to expose this to the LAN.
let ccDoneMainWindow: BrowserWindow | null = null
let ccDonePort = 0
const ccDoneServer = http.createServer((req, res) => {
  res.writeHead(200)
  res.end()
  // URL: /cc-done/<terminalId>
  const match = req.url?.match(/^\/cc-done\/(.+)$/)
  if (match && ccDoneMainWindow && !ccDoneMainWindow.isDestroyed()) {
    ccDoneMainWindow.webContents.send('terminal:ccDone', decodeURIComponent(match[1]))
  }
})
ccDoneServer.listen(0, '127.0.0.1', () => {
  ccDonePort = (ccDoneServer.address() as any).port
})

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  ccDoneMainWindow = mainWindow
  ipcHandlersMainWindow = mainWindow
  if (!is.dev || process.env.UPDATER_DEV_FORCE === '1') {
    void (async () => {
      const cfg = await configService.load()
      if (cfg.updaterAutoCheckEnabled) updaterService.start()
    })()
  }
  ipcMain.handle('terminal:create', (_, id: string, cols: number, rows: number, cwd?: string, containerId?: string, containerCwd?: string) => {
    // Defence-in-depth: id flows into a shell command inside the container hook
    // (see container-manager.ensureStopHook). Reject anything outside our own
    // `term-<n>` format so a compromised renderer can't inject metacharacters.
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new Error('Invalid terminal id')
    }
    let resolvedContainerId = containerId
    if (!resolvedContainerId && cwd) {
      const status = containerManager.getStatus(cwd)
      if (status.state === 'running' && status.containerId) {
        resolvedContainerId = status.containerId
      }
    }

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
      },
      resolvedContainerId,
      containerCwd
    )
    // Inject Claude Code Stop hook for instant task-done detection via HTTP
    if (resolvedContainerId && ccDonePort) {
      containerManager.ensureStopHook(resolvedContainerId, id, ccDonePort)
    }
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

  // Clipboard handlers
  ipcMain.handle('clipboard:readText', () => {
    return clipboard.readText()
  })

  ipcMain.handle('clipboard:writeText', (_, text: string) => {
    clipboard.writeText(text)
  })

  ipcMain.handle('clipboard:readImage', () => {
    const image = clipboard.readImage()
    if (image.isEmpty()) return null
    return image.toDataURL()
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

  ipcMain.handle('file:showInFolder', (_, filePath: string) => {
    shell.showItemInFolder(filePath)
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

  ipcMain.handle('git:push', (_, cwd: string) => {
    return gitService.push(cwd)
  })

  ipcMain.handle('git:pull', (_, cwd: string) => {
    return gitService.pull(cwd)
  })

  ipcMain.handle('git:discard', (_, cwd: string, filePath: string) => {
    return gitService.discard(cwd, filePath)
  })

  ipcMain.handle('git:stageHunk', (_, cwd: string, patch: string) => {
    return gitService.stageHunk(cwd, patch)
  })

  ipcMain.handle('git:discardHunk', (_, cwd: string, patch: string) => {
    return gitService.discardHunk(cwd, patch)
  })

  ipcMain.handle('git:branch', (_, cwd: string) => {
    return gitService.getBranch(cwd)
  })

  ipcMain.handle('git:listBranches', (_, cwd: string) => {
    return gitService.listBranches(cwd)
  })

  ipcMain.handle('git:checkout', (_, cwd: string, branch: string, create: boolean) => {
    return gitService.checkout(cwd, branch, create)
  })

  // Repo handlers
  ipcMain.handle('repo:fetchGitHub', async (_, token: string) => {
    try {
      return await repoManager.fetchGitHubRepos(token)
    } catch (err: any) {
      // Rethrow as a plain error so Electron doesn't dump the full stack to console
      throw new Error(err.cause?.code === 'ENOTFOUND' ? 'Network error' : err.message || 'Fetch failed')
    }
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

  // Config handlers
  ipcMain.handle('config:load', () => {
    return configService.load()
  })

  ipcMain.handle('config:save', async (_, config) => {
    await configService.save(config)
    if (config.reposDirectory) {
      repoManager.setReposDir(config.reposDirectory)
    }
  })

  ipcMain.handle('config:get', (_, key: string) => {
    return configService.get(key as any)
  })

  ipcMain.handle('config:set', (_, key: string, value: any) => {
    return configService.set(key as any, value)
  })

  // Sync handlers
  ipcMain.handle('sync:init', (_, repoUrl: string) => {
    return syncService.init(repoUrl)
  })

  ipcMain.handle('sync:pull', () => {
    return syncService.pull()
  })

  ipcMain.handle('sync:push', () => {
    return syncService.push()
  })

  ipcMain.handle('sync:listCloud', () => {
    return syncService.listCloud()
  })

  ipcMain.handle('sync:listProject', (_, projectPath: string) => {
    return syncService.listProject(projectPath)
  })

  ipcMain.handle('sync:fetchToProject', (_, projectPath: string) => {
    return syncService.fetchToProject(projectPath)
  })

  ipcMain.handle('sync:pushItem', (_, projectPath: string, itemPath: string, type: 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin') => {
    return syncService.pushFromProject(projectPath, itemPath, type)
  })

  ipcMain.handle('sync:removeFromSync', (_, type: string, name: string) => {
    return syncService.removeFromSync(type as any, name)
  })

  ipcMain.handle('sync:pushAll', (_, projectPath: string) => {
    return syncService.pushAllFromProject(projectPath)
  })

  ipcMain.handle('sync:listLocal', () => {
    return syncService.listLocalClaudeConfig()
  })

  // Container handlers
  ipcMain.handle('container:checkDocker', () => {
    return containerManager.checkDocker()
  })

  ipcMain.handle('container:startDocker', () => {
    return containerManager.startDocker()
  })

  ipcMain.handle('container:hasConfig', (_, projectPath: string) => {
    return containerManager.hasDevcontainer(projectPath)
  })

  ipcMain.handle('container:readConfig', (_, projectPath: string) => {
    return containerManager.readConfig(projectPath)
  })

  ipcMain.handle('container:writeConfig', (_, projectPath: string, config: any) => {
    return containerManager.writeConfig(projectPath, config)
  })

  ipcMain.handle('container:autoGenerate', (_, projectPath: string) => {
    return containerManager.autoGenerate(projectPath)
  })

  ipcMain.handle('container:start', (_, projectPath: string) => {
    return containerManager.start(projectPath, (log) => {
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('container:log', projectPath, log)
      }
    })
  })

  ipcMain.handle('container:stop', (_, projectPath: string) => {
    return containerManager.stop(projectPath)
  })

  ipcMain.handle('container:status', (_, projectPath: string) => {
    return containerManager.getStatus(projectPath)
  })

  ipcMain.handle('container:rebuild', (_, projectPath: string) => {
    return containerManager.rebuild(projectPath)
  })

  ipcMain.handle('container:remove', (_, projectPath: string) => {
    return containerManager.remove(projectPath)
  })

  ipcMain.handle('container:exec', (_, projectPath: string, command: string[]) => {
    return containerManager.exec(projectPath, command)
  })

  ipcMain.handle('container:listContainerItems', (_, projectPath: string) => {
    return containerManager.listContainerItems(projectPath)
  })

  ipcMain.handle('container:listAll', () => {
    return containerManager.listAll()
  })

  ipcMain.handle('container:pushSyncToContainer', (_, projectPath: string, syncSubdir: string, itemName: string) => {
    return containerManager.pushSyncItemToContainer(projectPath, syncSubdir, itemName)
  })

  ipcMain.handle('container:removeFromContainer', (_, projectPath: string, subdir: string, itemName: string) => {
    return containerManager.removeFromContainer(projectPath, subdir, itemName)
  })

  // Worktree handlers
  ipcMain.handle('worktree:list', (_, containerId: string, projectPath: string) => {
    return worktreeManager.list(containerId, projectPath)
  })

  ipcMain.handle('worktree:create', (_, containerId: string, projectPath: string, name: string) => {
    return worktreeManager.create(containerId, projectPath, name)
  })

  ipcMain.handle('worktree:resolve', (_, sessionId: string, action: 'merge' | 'rebase' | 'discard' | 'stash' | 'keep') => {
    return worktreeManager.resolve(sessionId, action)
  })

  ipcMain.handle('worktree:remove', (_, sessionId: string) => {
    return worktreeManager.remove(sessionId)
  })

  ipcMain.on('worktree:setActive', (_, sessionId: string, terminalId: string) => {
    worktreeManager.setActive(sessionId, terminalId)
  })

  ipcMain.on('worktree:setDormant', (_, sessionId: string) => {
    worktreeManager.setDormant(sessionId)
  })

  ipcMain.handle('worktree:getAheadCount', (_, containerId: string, projectPath: string, branch: string) => {
    return worktreeManager.getAheadCount(containerId, projectPath, branch)
  })

  ipcMain.handle('worktree:listProjects', () => {
    return worktreeManager.listProjects()
  })

  // Wire up OSC events from PTY to renderer
  ptyManager.setOscHandler((event) => {
    if (mainWindow.isDestroyed()) return
    if (event.type === 'cctree-request') {
      mainWindow.webContents.send('worktree:sessionRequest', event.terminalId, event.pid)
    } else if (event.type === 'cc-start') {
      mainWindow.webContents.send('worktree:ccStart', event.terminalId)
    } else if (event.type === 'cc-stop') {
      mainWindow.webContents.send('worktree:ccStop', event.terminalId)
    } else if (event.type === 'cc-done') {
      mainWindow.webContents.send('terminal:ccDone', event.terminalId)
    }
  })

  // Cleanup handlers
  ipcMain.handle('cleanup:runCheck', () => {
    return cleanupScheduler.runCheck()
  })

  ipcMain.handle('cleanup:keep', (_, repoPath: string) => {
    return cleanupScheduler.keepRepo(repoPath)
  })

  ipcMain.handle('cleanup:delete', (_, repoPath: string) => {
    return cleanupScheduler.deleteRepo(repoPath)
  })

  ipcMain.handle('cleanup:commitAndDelete', (_, repoPath: string) => {
    return cleanupScheduler.commitAndDelete(repoPath)
  })

  ipcMain.handle('cleanup:snooze', (_, repoPath: string, days: number) => {
    return cleanupScheduler.snoozeRepo(repoPath, days)
  })

  // Start cleanup scheduler — sends notifications to the renderer
  cleanupScheduler.start((candidates) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('cleanup:notify', candidates)
    }
  })

  // ── Updater ─────────────────────────────────────────────
  ipcMain.handle('updater:getState', () => updaterService.getState())
  ipcMain.handle('updater:getCurrentVersion', () => app.getVersion())
  ipcMain.handle('updater:getSettings', async () => {
    const cfg = await configService.load()
    return {
      autoCheckEnabled: cfg.updaterAutoCheckEnabled,
      channel: cfg.updaterChannel
    }
  })
  ipcMain.handle('updater:setSettings', async (_evt, patch: { autoCheckEnabled?: boolean }) => {
    if (typeof patch.autoCheckEnabled === 'boolean') {
      await configService.set('updaterAutoCheckEnabled', patch.autoCheckEnabled)
      if (patch.autoCheckEnabled) {
        updaterService.start()
      } else {
        updaterService.stopScheduler()
      }
    }
  })
  ipcMain.handle('updater:checkNow', () => updaterService.checkNow())
  ipcMain.handle('updater:installAndRestart', async (_evt, opts?: { force?: boolean }) => {
    return updaterService.installAndRestart(opts?.force === true)
  })
  ipcMain.handle('updater:openReleasesPage', async () => {
    await shell.openExternal('https://github.com/bohous04/claudeTerm/releases')
  })
  if (process.env.UPDATER_TEST_MODE === '1') {
    ipcMain.handle(
      'updater:__test_emit',
      (_evt, event: string, payload?: unknown) => {
        updaterService.testEmit(event, payload)
      }
    )
  }

  mainWindow.on('closed', () => {
    ptyManager.destroyAll()
    fileService.unwatchAll()
    cleanupScheduler.stop()
    containerManager.stopAll()
  })
}

export { ptyManager, containerManager, worktreeManager }
