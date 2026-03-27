import { create } from 'zustand'

export interface FileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number
  modified: number
}

interface ProjectState {
  currentProjectPath: string | null
  files: FileEntry[]
  expandedDirs: Set<string>
  selectedFile: string | null
  dirContents: Record<string, FileEntry[]>
  setCurrentProject: (path: string | null) => void
  setFiles: (files: FileEntry[]) => void
  toggleDir: (path: string) => void
  setSelectedFile: (path: string | null) => void
  setDirContents: (path: string, files: FileEntry[]) => void
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  currentProjectPath: null,
  files: [],
  expandedDirs: new Set<string>(),
  selectedFile: null,
  dirContents: {},

  setCurrentProject: (path) =>
    set({
      currentProjectPath: path,
      files: [],
      expandedDirs: new Set<string>(),
      selectedFile: null,
      dirContents: {}
    }),

  setFiles: (files) => set({ files }),

  toggleDir: (path) =>
    set((s) => {
      const next = new Set(s.expandedDirs)
      if (next.has(path)) {
        next.delete(path)
      } else {
        next.add(path)
      }
      return { expandedDirs: next }
    }),

  setSelectedFile: (path) => set({ selectedFile: path }),

  setDirContents: (path, files) =>
    set((s) => ({
      dirContents: { ...s.dirContents, [path]: files }
    }))
}))
