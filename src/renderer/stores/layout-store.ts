import { create } from 'zustand'

export type SidebarPanel = 'repos' | 'files' | 'git' | 'containers' | 'skills' | 'settings' | 'sessions'

interface LayoutState {
  activePanel: SidebarPanel
  sidebarVisible: boolean
  sidebarWidth: number
  setActivePanel: (panel: SidebarPanel) => void
  toggleSidebar: () => void
  togglePanel: (panel: SidebarPanel) => void
  setSidebarWidth: (width: number) => void
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  activePanel: 'repos',
  sidebarVisible: true,
  sidebarWidth: 240,

  setActivePanel: (panel) => set({ activePanel: panel, sidebarVisible: true }),

  toggleSidebar: () => set((s) => ({ sidebarVisible: !s.sidebarVisible })),

  togglePanel: (panel) => {
    const { activePanel, sidebarVisible } = get()
    if (activePanel === panel && sidebarVisible) {
      set({ sidebarVisible: false })
    } else {
      set({ activePanel: panel, sidebarVisible: true })
    }
  },

  setSidebarWidth: (width) => set({ sidebarWidth: Math.max(160, Math.min(500, width)) })
}))
