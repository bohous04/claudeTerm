import { create } from 'zustand'

interface DockState {
  openMarkdownFile: (filePath: string) => void
  setOpenMarkdownFile: (fn: (filePath: string) => void) => void
  openDiffView: (filePath: string, projectPath: string, staged: boolean) => void
  setOpenDiffView: (fn: (filePath: string, projectPath: string, staged: boolean) => void) => void
  openNewTerminal: (targetPath?: string) => void
  setOpenNewTerminal: (fn: (targetPath?: string) => void) => void
  closeContainerTabs: (containerId?: string) => void
  setCloseContainerTabs: (fn: (containerId?: string) => void) => void
  focusContainerTab: (containerId: string) => void
  setFocusContainerTab: (fn: (containerId: string) => void) => void
  focusSessionTab: (sessionId: string | null, containerId: string) => void
  setFocusSessionTab: (fn: (sessionId: string | null, containerId: string) => void) => void
  dismissOverlay: () => void
  setDismissOverlay: (fn: () => void) => void
}

export const useDockStore = create<DockState>((set) => ({
  openMarkdownFile: () => {},
  setOpenMarkdownFile: (fn) => set({ openMarkdownFile: fn }),
  openDiffView: () => {},
  setOpenDiffView: (fn) => set({ openDiffView: fn }),
  openNewTerminal: () => {},
  setOpenNewTerminal: (fn) => set({ openNewTerminal: fn }),
  closeContainerTabs: () => {},
  setCloseContainerTabs: (fn) => set({ closeContainerTabs: fn }),
  focusContainerTab: () => {},
  setFocusContainerTab: (fn) => set({ focusContainerTab: fn }),
  focusSessionTab: () => {},
  setFocusSessionTab: (fn) => set({ focusSessionTab: fn }),
  dismissOverlay: () => {},
  setDismissOverlay: (fn) => set({ dismissOverlay: fn })
}))
