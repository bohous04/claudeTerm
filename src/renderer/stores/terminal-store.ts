import { create } from 'zustand'

export interface TerminalSession {
  id: string
  title: string
  isActive: boolean
}

interface TerminalState {
  sessions: TerminalSession[]
  addSession: (id: string, title: string) => void
  removeSession: (id: string) => void
  updateTitle: (id: string, title: string) => void
}

export const useTerminalStore = create<TerminalState>((set) => ({
  sessions: [],

  addSession: (id, title) =>
    set((s) => ({
      sessions: [...s.sessions, { id, title, isActive: true }]
    })),

  removeSession: (id) =>
    set((s) => ({
      sessions: s.sessions.filter((t) => t.id !== id)
    })),

  updateTitle: (id, title) =>
    set((s) => ({
      sessions: s.sessions.map((t) => (t.id === id ? { ...t, title } : t))
    }))
}))
