import { contextBridge, ipcRenderer, clipboard, nativeImage } from 'electron'
import type { ElectronAPI } from './types'

const api: ElectronAPI = {
  terminal: {
    create: (id, cols, rows, cwd) =>
      ipcRenderer.invoke('terminal:create', id, cols, rows, cwd),
    write: (id, data) =>
      ipcRenderer.send('terminal:write', id, data),
    resize: (id, cols, rows) =>
      ipcRenderer.send('terminal:resize', id, cols, rows),
    destroy: (id) =>
      ipcRenderer.invoke('terminal:destroy', id),
    onData: (callback) => {
      ipcRenderer.on('terminal:data', (_, id, data) => callback(id, data))
    },
    onExit: (callback) => {
      ipcRenderer.on('terminal:exit', (_, id, exitCode) => callback(id, exitCode))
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
    readText: async () => clipboard.readText(),
    readImage: async () => {
      const image = nativeImage.createFromBuffer(clipboard.readBuffer('image/png'))
      if (image.isEmpty()) return null
      return image.toDataURL()
    }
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
    branch: (cwd) =>
      ipcRenderer.invoke('git:branch', cwd)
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
    pushAll: (projectPath) =>
      ipcRenderer.invoke('sync:pushAll', projectPath)
  }
}

contextBridge.exposeInMainWorld('api', api)
