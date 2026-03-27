import { create } from 'zustand'
import type { GitFileChange } from '../../preload/types'

interface GitState {
  isRepo: boolean
  branch: string
  changes: GitFileChange[]
  commitMessage: string
  loading: boolean
  setIsRepo: (v: boolean) => void
  setBranch: (b: string) => void
  setChanges: (c: GitFileChange[]) => void
  setCommitMessage: (m: string) => void
  setLoading: (l: boolean) => void
  refresh: (cwd: string) => Promise<void>
}

export const useGitStore = create<GitState>((set) => ({
  isRepo: false,
  branch: '',
  changes: [],
  commitMessage: '',
  loading: false,

  setIsRepo: (v) => set({ isRepo: v }),
  setBranch: (b) => set({ branch: b }),
  setChanges: (c) => set({ changes: c }),
  setCommitMessage: (m) => set({ commitMessage: m }),
  setLoading: (l) => set({ loading: l }),

  refresh: async (cwd: string) => {
    set({ loading: true })
    try {
      const isRepo = await window.api.git.isRepo(cwd)
      if (!isRepo) {
        set({ isRepo: false, branch: '', changes: [], loading: false })
        return
      }
      const status = await window.api.git.status(cwd)
      set({
        isRepo: true,
        branch: status.branch,
        changes: status.changes,
        loading: false
      })
    } catch {
      set({ isRepo: false, branch: '', changes: [], loading: false })
    }
  }
}))
