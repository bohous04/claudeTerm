import { create } from 'zustand'

export interface FileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number
  modified: number
}

/**
 * Translate a host path inside a project to its matching path inside the dev
 * container, which mounts the project at `/workspaces/<projectName>`.
 * Returns the container workspace root if `hostPath` is outside `projectPath`.
 */
export function hostToContainerPath(projectPath: string, hostPath: string): string {
  const projectName = projectPath.split('/').pop() || ''
  const relativePath = hostPath.startsWith(projectPath)
    ? hostPath.slice(projectPath.length)
    : ''
  return `/workspaces/${projectName}${relativePath}`
}

interface ProjectState {
  currentProjectPath: string | null
  containerId: string | null
  files: FileEntry[]
  expandedDirs: Set<string>
  selectedFile: string | null
  dirContents: Record<string, FileEntry[]>
  setCurrentProject: (path: string | null) => void
  setContainerId: (id: string | null) => void
  setFiles: (files: FileEntry[]) => void
  toggleDir: (path: string) => void
  setSelectedFile: (path: string | null) => void
  setDirContents: (path: string, files: FileEntry[]) => void
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  currentProjectPath: null,
  containerId: null,
  files: [],
  expandedDirs: new Set<string>(),
  selectedFile: null,
  dirContents: {},

  setCurrentProject: (path) =>
    set({
      currentProjectPath: path,
      containerId: null, // Reset — callers set it after if container is running
      files: [],
      expandedDirs: new Set<string>(),
      selectedFile: null,
      dirContents: {}
    }),

  setContainerId: (id) => set({ containerId: id }),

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
