import { create } from 'zustand'
import type { UpdaterState } from '../../preload/types'

interface UpdaterStore {
  state: UpdaterState
  currentVersion: string
  autoCheckEnabled: boolean
  toastDismissedForVersion: string | null

  setState: (s: UpdaterState) => void
  setCurrentVersion: (v: string) => void
  setAutoCheck: (enabled: boolean) => void
  dismissToast: (version: string) => void
}

export const useUpdaterStore = create<UpdaterStore>((set) => ({
  state: { kind: 'idle' },
  currentVersion: '0.0.0',
  autoCheckEnabled: true,
  toastDismissedForVersion: null,

  setState: (s) => set((prev) => {
    // When a *new* downloaded version arrives, clear any older dismissal.
    if (s.kind === 'downloaded' && prev.toastDismissedForVersion !== s.version) {
      return { state: s, toastDismissedForVersion: null }
    }
    return { state: s }
  }),
  setCurrentVersion: (v) => set({ currentVersion: v }),
  setAutoCheck: (enabled) => set({ autoCheckEnabled: enabled }),
  dismissToast: (version) => set({ toastDismissedForVersion: version })
}))

export const selectIsUpdateReady = (s: UpdaterStore): boolean =>
  s.state.kind === 'downloaded' && s.toastDismissedForVersion !== s.state.version

export const selectDownloadedVersion = (s: UpdaterStore): string | null =>
  s.state.kind === 'downloaded' ? s.state.version : null
