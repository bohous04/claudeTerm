import { contextBridge, ipcRenderer } from 'electron'
import type { ElectronAPI, UpdaterState, UpdateStage } from './types'

const api: ElectronAPI = {
  terminal: {
    create: (id, cols, rows, cwd, containerId, containerCwd) =>
      ipcRenderer.invoke('terminal:create', id, cols, rows, cwd, containerId, containerCwd),
    write: (id, data) =>
      ipcRenderer.send('terminal:write', id, data),
    resize: (id, cols, rows) =>
      ipcRenderer.send('terminal:resize', id, cols, rows),
    destroy: (id) =>
      ipcRenderer.invoke('terminal:destroy', id),
    onData: (callback) => {
      const handler = (_: unknown, id: string, data: string) => callback(id, data)
      ipcRenderer.on('terminal:data', handler)
      return () => { ipcRenderer.removeListener('terminal:data', handler) }
    },
    onExit: (callback) => {
      const handler = (_: unknown, id: string, exitCode: number) => callback(id, exitCode)
      ipcRenderer.on('terminal:exit', handler)
      return () => { ipcRenderer.removeListener('terminal:exit', handler) }
    },
    onCCDone: (callback) => {
      const handler = (_: unknown, id: string) => callback(id)
      ipcRenderer.on('terminal:ccDone', handler)
      return () => { ipcRenderer.removeListener('terminal:ccDone', handler) }
    }
  },
  window: {
    platform: process.platform,
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximizeChange: (callback) => {
      ipcRenderer.on('window:maximizeChange', (_, maximized) => callback(maximized))
    }
  },
  clipboard: {
    readText: () => ipcRenderer.invoke('clipboard:readText'),
    writeText: (text) => ipcRenderer.invoke('clipboard:writeText', text),
    readImage: () => ipcRenderer.invoke('clipboard:readImage')
  },
  file: {
    readDir: (dirPath) =>
      ipcRenderer.invoke('file:readDir', dirPath),
    readFile: (filePath) =>
      ipcRenderer.invoke('file:readFile', filePath),
    writeFile: (filePath, content) =>
      ipcRenderer.invoke('file:writeFile', filePath, content),
    createFile: (filePath) =>
      ipcRenderer.invoke('file:createFile', filePath),
    createDir: (dirPath) =>
      ipcRenderer.invoke('file:createDir', dirPath),
    delete: (targetPath) =>
      ipcRenderer.invoke('file:delete', targetPath),
    rename: (oldPath, newPath) =>
      ipcRenderer.invoke('file:rename', oldPath, newPath),
    openFolder: () =>
      ipcRenderer.invoke('file:openFolder'),
    showInFolder: (filePath) =>
      ipcRenderer.invoke('file:showInFolder', filePath),
    watch: (dirPath) =>
      ipcRenderer.invoke('file:watch', dirPath),
    unwatch: (dirPath) =>
      ipcRenderer.invoke('file:unwatch', dirPath),
    onFileChanged: (callback) => {
      ipcRenderer.on('file:changed', (_, event, filePath) => callback(event, filePath))
    }
  },
  git: {
    isRepo: (cwd) =>
      ipcRenderer.invoke('git:isRepo', cwd),
    status: (cwd) =>
      ipcRenderer.invoke('git:status', cwd),
    diff: (cwd, filePath, staged) =>
      ipcRenderer.invoke('git:diff', cwd, filePath, staged),
    stage: (cwd, filePath) =>
      ipcRenderer.invoke('git:stage', cwd, filePath),
    unstage: (cwd, filePath) =>
      ipcRenderer.invoke('git:unstage', cwd, filePath),
    commit: (cwd, message) =>
      ipcRenderer.invoke('git:commit', cwd, message),
    push: (cwd) =>
      ipcRenderer.invoke('git:push', cwd),
    pull: (cwd) =>
      ipcRenderer.invoke('git:pull', cwd),
    discard: (cwd, filePath) =>
      ipcRenderer.invoke('git:discard', cwd, filePath),
    stageHunk: (cwd, patch) =>
      ipcRenderer.invoke('git:stageHunk', cwd, patch),
    discardHunk: (cwd, patch) =>
      ipcRenderer.invoke('git:discardHunk', cwd, patch),
    branch: (cwd) =>
      ipcRenderer.invoke('git:branch', cwd),
    listBranches: (cwd) =>
      ipcRenderer.invoke('git:listBranches', cwd),
    checkout: (cwd, branch, create) =>
      ipcRenderer.invoke('git:checkout', cwd, branch, create)
  },
  repo: {
    fetchGitHub: (token) =>
      ipcRenderer.invoke('repo:fetchGitHub', token),
    getLocal: () =>
      ipcRenderer.invoke('repo:getLocal'),
    clone: (cloneUrl, name) =>
      ipcRenderer.invoke('repo:clone', cloneUrl, name),
    delete: (localPath) =>
      ipcRenderer.invoke('repo:delete', localPath),
    updateLastUsed: (repoPath) =>
      ipcRenderer.invoke('repo:updateLastUsed', repoPath),
    getReposDir: () =>
      ipcRenderer.invoke('repo:getReposDir'),
    openInExternal: (localPath, editor) =>
      ipcRenderer.invoke('repo:openInExternal', localPath, editor)
  },
  config: {
    load: () =>
      ipcRenderer.invoke('config:load'),
    save: (config) =>
      ipcRenderer.invoke('config:save', config),
    get: (key) =>
      ipcRenderer.invoke('config:get', key),
    set: (key, value) =>
      ipcRenderer.invoke('config:set', key, value)
  },
  sync: {
    init: (repoUrl) =>
      ipcRenderer.invoke('sync:init', repoUrl),
    pull: () =>
      ipcRenderer.invoke('sync:pull'),
    push: () =>
      ipcRenderer.invoke('sync:push'),
    listCloud: () =>
      ipcRenderer.invoke('sync:listCloud'),
    listProject: (projectPath) =>
      ipcRenderer.invoke('sync:listProject', projectPath),
    fetchToProject: (projectPath) =>
      ipcRenderer.invoke('sync:fetchToProject', projectPath),
    pushItem: (projectPath, itemPath, type) =>
      ipcRenderer.invoke('sync:pushItem', projectPath, itemPath, type),
    removeFromSync: (type, name) =>
      ipcRenderer.invoke('sync:removeFromSync', type, name),
    pushAll: (projectPath) =>
      ipcRenderer.invoke('sync:pushAll', projectPath),
    listLocal: () =>
      ipcRenderer.invoke('sync:listLocal')
  },
  container: {
    checkDocker: () =>
      ipcRenderer.invoke('container:checkDocker'),
    startDocker: () =>
      ipcRenderer.invoke('container:startDocker'),
    hasConfig: (projectPath) =>
      ipcRenderer.invoke('container:hasConfig', projectPath),
    readConfig: (projectPath) =>
      ipcRenderer.invoke('container:readConfig', projectPath),
    writeConfig: (projectPath, config) =>
      ipcRenderer.invoke('container:writeConfig', projectPath, config),
    autoGenerate: (projectPath) =>
      ipcRenderer.invoke('container:autoGenerate', projectPath),
    start: (projectPath) =>
      ipcRenderer.invoke('container:start', projectPath),
    stop: (projectPath) =>
      ipcRenderer.invoke('container:stop', projectPath),
    status: (projectPath) =>
      ipcRenderer.invoke('container:status', projectPath),
    rebuild: (projectPath) =>
      ipcRenderer.invoke('container:rebuild', projectPath),
    remove: (projectPath) =>
      ipcRenderer.invoke('container:remove', projectPath),
    exec: (projectPath, command) =>
      ipcRenderer.invoke('container:exec', projectPath, command),
    listContainerItems: (projectPath) =>
      ipcRenderer.invoke('container:listContainerItems', projectPath),
    listAll: () =>
      ipcRenderer.invoke('container:listAll'),
    pushSyncToContainer: (projectPath, syncSubdir, itemName) =>
      ipcRenderer.invoke('container:pushSyncToContainer', projectPath, syncSubdir, itemName),
    removeFromContainer: (projectPath, subdir, itemName) =>
      ipcRenderer.invoke('container:removeFromContainer', projectPath, subdir, itemName),
    onLog: (callback) => {
      const handler = (_: any, projectPath: string, log: string) => callback(projectPath, log)
      ipcRenderer.on('container:log', handler)
      return () => { ipcRenderer.removeListener('container:log', handler) }
    }
  },
  cleanup: {
    runCheck: () =>
      ipcRenderer.invoke('cleanup:runCheck'),
    keep: (repoPath) =>
      ipcRenderer.invoke('cleanup:keep', repoPath),
    delete: (repoPath) =>
      ipcRenderer.invoke('cleanup:delete', repoPath),
    commitAndDelete: (repoPath) =>
      ipcRenderer.invoke('cleanup:commitAndDelete', repoPath),
    snooze: (repoPath, days) =>
      ipcRenderer.invoke('cleanup:snooze', repoPath, days),
    onNotify: (callback) => {
      ipcRenderer.on('cleanup:notify', (_, candidates) => callback(candidates))
    }
  },
  worktree: {
    list: (containerId, projectPath) =>
      ipcRenderer.invoke('worktree:list', containerId, projectPath),
    create: (containerId, projectPath, name) =>
      ipcRenderer.invoke('worktree:create', containerId, projectPath, name),
    resolve: (sessionId, action) =>
      ipcRenderer.invoke('worktree:resolve', sessionId, action),
    remove: (sessionId) =>
      ipcRenderer.invoke('worktree:remove', sessionId),
    setActive: (sessionId, terminalId) =>
      ipcRenderer.send('worktree:setActive', sessionId, terminalId),
    setDormant: (sessionId) =>
      ipcRenderer.send('worktree:setDormant', sessionId),
    getAheadCount: (containerId, projectPath, branch) =>
      ipcRenderer.invoke('worktree:getAheadCount', containerId, projectPath, branch),
    listProjects: () =>
      ipcRenderer.invoke('worktree:listProjects'),
    onSessionRequest: (callback) => {
      const handler = (_: any, terminalId: string, pid: string) => callback(terminalId, pid)
      ipcRenderer.on('worktree:sessionRequest', handler)
      return () => { ipcRenderer.removeListener('worktree:sessionRequest', handler) }
    },
    onCCStart: (callback) => {
      const handler = (_: any, terminalId: string) => callback(terminalId)
      ipcRenderer.on('worktree:ccStart', handler)
      return () => { ipcRenderer.removeListener('worktree:ccStart', handler) }
    },
    onCCStop: (callback) => {
      const handler = (_: any, terminalId: string) => callback(terminalId)
      ipcRenderer.on('worktree:ccStop', handler)
      return () => { ipcRenderer.removeListener('worktree:ccStop', handler) }
    }
  },
  updater: {
    getState: () => ipcRenderer.invoke('updater:getState'),
    getCurrentVersion: () => ipcRenderer.invoke('updater:getCurrentVersion'),
    getSettings: () => ipcRenderer.invoke('updater:getSettings'),
    setSettings: (s) => ipcRenderer.invoke('updater:setSettings', s),
    checkNow: () => ipcRenderer.invoke('updater:checkNow'),
    installAndRestart: (opts) => ipcRenderer.invoke('updater:installAndRestart', opts ?? {}),
    onStateChange: (callback) => {
      const handler = (_: unknown, state: UpdaterState) => callback(state)
      ipcRenderer.on('updater:state-change', handler)
      return () => { ipcRenderer.removeListener('updater:state-change', handler) }
    },
    onError: (callback) => {
      const handler = (_: unknown, e: { message: string; stage: UpdateStage }) => callback(e)
      ipcRenderer.on('updater:error', handler)
      return () => { ipcRenderer.removeListener('updater:error', handler) }
    },
    openReleasesPage: () => ipcRenderer.invoke('updater:openReleasesPage')
  }
}

contextBridge.exposeInMainWorld('api', api)
