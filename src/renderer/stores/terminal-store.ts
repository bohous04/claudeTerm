import { create } from 'zustand'

export type TerminalStatus = 'idle' | 'working' | 'done'

export interface TerminalSession {
  id: string
  title: string
  isActive: boolean
}

interface TerminalState {
  sessions: TerminalSession[]
  statuses: Record<string, TerminalStatus>
  addSession: (id: string, title: string) => void
  removeSession: (id: string) => void
  updateTitle: (id: string, title: string) => void
  setStatus: (id: string, status: TerminalStatus) => void
}

export const useTerminalStore = create<TerminalState>((set) => ({
  sessions: [],
  statuses: {},

  addSession: (id, title) =>
    set((s) => ({
      sessions: [...s.sessions, { id, title, isActive: true }],
      statuses: { ...s.statuses, [id]: 'idle' }
    })),

  removeSession: (id) =>
    set((s) => {
      const { [id]: _, ...rest } = s.statuses
      return {
        sessions: s.sessions.filter((t) => t.id !== id),
        statuses: rest
      }
    }),

  updateTitle: (id, title) =>
    set((s) => ({
      sessions: s.sessions.map((t) => (t.id === id ? { ...t, title } : t))
    })),

  setStatus: (id, status) =>
    set((s) => {
      if (s.statuses[id] === status) return s
      return { statuses: { ...s.statuses, [id]: status } }
    })
}))
