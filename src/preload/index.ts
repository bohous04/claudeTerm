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
  }
}

contextBridge.exposeInMainWorld('api', api)
