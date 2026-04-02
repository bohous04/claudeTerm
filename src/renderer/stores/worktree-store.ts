import { create } from 'zustand'
import type { WorktreeSession } from '../../preload/types'

interface CCSession {
  terminalId: string
  isWorktree: boolean
  sessionId: string | null // null for main checkout CC sessions
}

interface WorktreeState {
  sessions: WorktreeSession[]
  ccSessions: CCSession[]
  viewingProjectPath: string | null

  setSessions: (sessions: WorktreeSession[]) => void
  addCCSession: (terminalId: string, isWorktree: boolean, sessionId: string | null) => void
  removeCCSession: (terminalId: string) => void
  setViewingProjectPath: (path: string | null) => void
  refresh: (containerId: string, projectPath: string) => Promise<void>
}

export const useWorktreeStore = create<WorktreeState>((set) => ({
  sessions: [],
  ccSessions: [],
  viewingProjectPath: null,

  setSessions: (sessions) => set({ sessions }),

  addCCSession: (terminalId, isWorktree, sessionId) =>
    set((s) => ({
      ccSessions: [
        ...s.ccSessions.filter((c) => c.terminalId !== terminalId),
        { terminalId, isWorktree, sessionId }
      ]
    })),

  removeCCSession: (terminalId) =>
    set((s) => ({
      ccSessions: s.ccSessions.filter((c) => c.terminalId !== terminalId)
    })),

  setViewingProjectPath: (path) => set({ viewingProjectPath: path }),

  refresh: async (containerId, projectPath) => {
    try {
      const sessions = await window.api.worktree.list(containerId, projectPath)
      set({ sessions })
    } catch {
      set({ sessions: [] })
    }
  }
}))
