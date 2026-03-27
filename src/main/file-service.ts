import fs from 'fs'
import path from 'path'
import chokidar from 'chokidar'

export interface FileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number
  modified: number
  children?: FileEntry[]
}

export class FileService {
  private watchers: Map<string, chokidar.FSWatcher> = new Map()

  async readDir(dirPath: string): Promise<FileEntry[]> {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true })
    const results: FileEntry[] = []

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name)
      try {
        const stat = await fs.promises.stat(fullPath)
        results.push({
          name: entry.name,
          path: fullPath,
          type: entry.isDirectory() ? 'directory' : 'file',
          size: stat.size,
          modified: stat.mtimeMs
        })
      } catch {
        // Skip entries we can't stat (broken symlinks, permission errors, etc.)
      }
    }

    // Sort: directories first, then files, alphabetical within each group
    results.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1
      }
      return a.name.localeCompare(b.name)
    })

    return results
  }

  async readFile(filePath: string): Promise<string> {
    return fs.promises.readFile(filePath, 'utf-8')
  }

  async writeFile(filePath: string, content: string): Promise<void> {
    await fs.promises.writeFile(filePath, content, 'utf-8')
  }

  async createFile(filePath: string): Promise<void> {
    await fs.promises.writeFile(filePath, '', 'utf-8')
  }

  async createDir(dirPath: string): Promise<void> {
    await fs.promises.mkdir(dirPath, { recursive: true })
  }

  async delete(targetPath: string): Promise<void> {
    const stat = await fs.promises.stat(targetPath)
    if (stat.isDirectory()) {
      await fs.promises.rm(targetPath, { recursive: true, force: true })
    } else {
      await fs.promises.unlink(targetPath)
    }
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    await fs.promises.rename(oldPath, newPath)
  }

  watch(
    dirPath: string,
    onChange: (event: string, filePath: string) => void
  ): void {
    // Stop existing watcher for this path if any
    this.unwatch(dirPath)

    const watcher = chokidar.watch(dirPath, {
      ignoreInitial: true,
      depth: 0,
      awaitWriteFinish: {
        stabilityThreshold: 100,
        pollInterval: 50
      }
    })

    watcher
      .on('add', (filePath) => onChange('add', filePath))
      .on('change', (filePath) => onChange('change', filePath))
      .on('unlink', (filePath) => onChange('unlink', filePath))
      .on('addDir', (filePath) => onChange('addDir', filePath))
      .on('unlinkDir', (filePath) => onChange('unlinkDir', filePath))

    this.watchers.set(dirPath, watcher)
  }

  unwatch(dirPath: string): void {
    const watcher = this.watchers.get(dirPath)
    if (watcher) {
      watcher.close()
      this.watchers.delete(dirPath)
    }
  }

  unwatchAll(): void {
    for (const dirPath of this.watchers.keys()) {
      this.unwatch(dirPath)
    }
  }
}
