export interface TerminalAPI {
  create: (id: string, cols: number, rows: number, cwd?: string) => Promise<void>
  write: (id: string, data: string) => void
  resize: (id: string, cols: number, rows: number) => void
  destroy: (id: string) => Promise<void>
  onData: (callback: (id: string, data: string) => void) => void
  onExit: (callback: (id: string, exitCode: number) => void) => void
}

export interface WindowAPI {
  platform: string
  minimize: () => void
  maximize: () => void
  close: () => void
  isMaximized: () => Promise<boolean>
  onMaximizeChange: (callback: (maximized: boolean) => void) => void
}

export interface ClipboardAPI {
  readText: () => Promise<string>
  readImage: () => Promise<string | null>
}

export interface ElectronAPI {
  terminal: TerminalAPI
  window: WindowAPI
  clipboard: ClipboardAPI
}

declare global {
  interface Window {
    api: ElectronAPI
  }
}
