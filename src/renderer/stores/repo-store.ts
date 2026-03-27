import { create } from 'zustand'

export interface RepoInfo {
  name: string
  fullName: string
  cloneUrl: string
  description: string
  language: string | null
  size: number
  isPrivate: boolean
  updatedAt: string
  localPath: string | null
  isCloned: boolean
  lastUsed: number | null
  hasLocalChanges: boolean
}

export type FilterTab = 'all' | 'cloned' | 'cloud' | 'manual'

interface RepoState {
  repos: RepoInfo[]
  manualRepos: RepoInfo[]
  filter: FilterTab
  searchQuery: string
  loading: boolean
  githubToken: string | null
  setRepos: (repos: RepoInfo[]) => void
  addManualRepo: (repo: RepoInfo) => void
  setFilter: (f: FilterTab) => void
  setSearchQuery: (q: string) => void
  setLoading: (l: boolean) => void
  setGithubToken: (t: string | null) => void
  getFilteredRepos: () => RepoInfo[]
}

export const useRepoStore = create<RepoState>((set, get) => ({
  repos: [],
  manualRepos: [],
  filter: 'all',
  searchQuery: '',
  loading: false,
  githubToken: null,

  setRepos: (repos) => set({ repos }),

  addManualRepo: (repo) =>
    set((s) => ({ manualRepos: [...s.manualRepos, repo] })),

  setFilter: (f) => set({ filter: f }),

  setSearchQuery: (q) => set({ searchQuery: q }),

  setLoading: (l) => set({ loading: l }),

  setGithubToken: (t) => set({ githubToken: t }),

  getFilteredRepos: () => {
    const { repos, manualRepos, filter, searchQuery } = get()
    const combined = [...repos, ...manualRepos]
    const query = searchQuery.toLowerCase()

    const manualNames = new Set(manualRepos.map((r) => r.fullName))

    let filtered = combined

    // Filter by search query
    if (query) {
      filtered = filtered.filter(
        (r) => r.name.toLowerCase().includes(query) || r.fullName.toLowerCase().includes(query)
      )
    }

    // Filter by tab
    switch (filter) {
      case 'cloned':
        filtered = filtered.filter((r) => r.isCloned)
        break
      case 'cloud':
        filtered = filtered.filter((r) => !r.isCloned && !manualNames.has(r.fullName))
        break
      case 'manual':
        filtered = filtered.filter((r) => manualNames.has(r.fullName))
        break
      case 'all':
      default:
        break
    }

    // Sort: cloned repos first (by lastUsed desc), then cloud repos (by updatedAt desc)
    filtered.sort((a, b) => {
      if (a.isCloned && !b.isCloned) return -1
      if (!a.isCloned && b.isCloned) return 1
      if (a.isCloned && b.isCloned) {
        return (b.lastUsed ?? 0) - (a.lastUsed ?? 0)
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    })

    return filtered
  }
}))
