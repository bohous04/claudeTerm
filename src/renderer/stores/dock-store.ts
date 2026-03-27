import { create } from 'zustand'

interface DockState {
  openMarkdownFile: (filePath: string) => void
  setOpenMarkdownFile: (fn: (filePath: string) => void) => void
}

export const useDockStore = create<DockState>((set) => ({
  openMarkdownFile: () => {},
  setOpenMarkdownFile: (fn) => set({ openMarkdownFile: fn })
}))
