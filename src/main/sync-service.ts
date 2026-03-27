import { execFile } from 'child_process'
import { promisify } from 'util'
import fs from 'fs/promises'
import path from 'path'
import os from 'os'

const execFileAsync = promisify(execFile)

export interface SyncItem {
  name: string
  path: string
  type: 'skill' | 'mcp'
  source: 'local' | 'cloud' | 'both'
  lastModified: number
  conflicted: boolean
}

export class SyncService {
  private syncDir: string

  constructor() {
    this.syncDir = path.join(os.homedir(), '.claudeterm', 'sync')
  }

  // Initialize or update the sync repo
  async init(repoUrl: string): Promise<void> {
    const exists = await this.dirExists(this.syncDir)

    if (!exists) {
      // Ensure parent directory exists
      await fs.mkdir(path.dirname(this.syncDir), { recursive: true })
      await execFileAsync('git', ['clone', repoUrl, this.syncDir])
    } else {
      const isGit = await this.isGitRepo(this.syncDir)
      if (isGit) {
        await execFileAsync('git', ['-C', this.syncDir, 'pull', '--rebase'])
      } else {
        // Directory exists but is not a git repo — remove and re-clone
        await fs.rm(this.syncDir, { recursive: true, force: true })
        await execFileAsync('git', ['clone', repoUrl, this.syncDir])
      }
    }

    // Ensure subdirectories exist
    await fs.mkdir(path.join(this.syncDir, 'skills'), { recursive: true })
    await fs.mkdir(path.join(this.syncDir, 'mcp-configs'), { recursive: true })
  }

  // Pull latest from sync repo
  async pull(): Promise<{ conflicts: string[] }> {
    const conflicts: string[] = []

    try {
      await execFileAsync('git', ['-C', this.syncDir, 'pull', '--rebase'])
    } catch (err: unknown) {
      // Check for merge conflicts
      const errMsg = err instanceof Error ? err.message : String(err)
      if (errMsg.includes('CONFLICT') || errMsg.includes('conflict')) {
        const { stdout } = await execFileAsync('git', [
          '-C', this.syncDir, 'diff', '--name-only', '--diff-filter=U'
        ])
        const conflictFiles = stdout.trim().split('\n').filter(Boolean)
        conflicts.push(...conflictFiles)

        // Abort the rebase so the repo is in a clean state
        try {
          await execFileAsync('git', ['-C', this.syncDir, 'rebase', '--abort'])
        } catch {
          // Ignore if abort fails
        }
      } else {
        throw err
      }
    }

    return { conflicts }
  }

  // Push local changes to sync repo
  async push(): Promise<void> {
    await execFileAsync('git', ['-C', this.syncDir, 'add', '-A'])

    // Check if there are changes to commit
    try {
      await execFileAsync('git', ['-C', this.syncDir, 'diff', '--cached', '--quiet'])
      // No changes staged — nothing to commit
      return
    } catch {
      // diff --cached --quiet exits non-zero when there ARE changes — proceed
    }

    const timestamp = new Date().toISOString()
    await execFileAsync('git', [
      '-C', this.syncDir, 'commit', '-m', `Sync update ${timestamp}`
    ])
    await execFileAsync('git', ['-C', this.syncDir, 'push'])
  }

  // List all items (skills + MCPs) from sync repo
  async listCloud(): Promise<SyncItem[]> {
    const items: SyncItem[] = []

    const skillsDir = path.join(this.syncDir, 'skills')
    const mcpDir = path.join(this.syncDir, 'mcp-configs')

    if (await this.dirExists(skillsDir)) {
      const entries = await fs.readdir(skillsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isFile()) {
          const fullPath = path.join(skillsDir, entry.name)
          const stat = await fs.stat(fullPath)
          items.push({
            name: entry.name,
            path: fullPath,
            type: 'skill',
            source: 'cloud',
            lastModified: stat.mtimeMs,
            conflicted: false
          })
        }
      }
    }

    if (await this.dirExists(mcpDir)) {
      const entries = await fs.readdir(mcpDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isFile()) {
          const fullPath = path.join(mcpDir, entry.name)
          const stat = await fs.stat(fullPath)
          items.push({
            name: entry.name,
            path: fullPath,
            type: 'mcp',
            source: 'cloud',
            lastModified: stat.mtimeMs,
            conflicted: false
          })
        }
      }
    }

    return items
  }

  // List items from a project's .claude directory
  async listProject(projectPath: string): Promise<SyncItem[]> {
    const items: SyncItem[] = []

    const skillsDir = path.join(projectPath, '.claude', 'skills')
    const mcpDir = path.join(projectPath, '.claude', 'mcp-configs')

    // Load cloud items to determine source
    const cloudItems = await this.listCloud()
    const cloudNames = new Map<string, SyncItem>()
    for (const ci of cloudItems) {
      cloudNames.set(`${ci.type}:${ci.name}`, ci)
    }

    if (await this.dirExists(skillsDir)) {
      const entries = await fs.readdir(skillsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isFile()) {
          const fullPath = path.join(skillsDir, entry.name)
          const stat = await fs.stat(fullPath)
          const key = `skill:${entry.name}`
          const inCloud = cloudNames.has(key)
          items.push({
            name: entry.name,
            path: fullPath,
            type: 'skill',
            source: inCloud ? 'both' : 'local',
            lastModified: stat.mtimeMs,
            conflicted: false
          })
          if (inCloud) cloudNames.delete(key)
        }
      }
    }

    if (await this.dirExists(mcpDir)) {
      const entries = await fs.readdir(mcpDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isFile()) {
          const fullPath = path.join(mcpDir, entry.name)
          const stat = await fs.stat(fullPath)
          const key = `mcp:${entry.name}`
          const inCloud = cloudNames.has(key)
          items.push({
            name: entry.name,
            path: fullPath,
            type: 'mcp',
            source: inCloud ? 'both' : 'local',
            lastModified: stat.mtimeMs,
            conflicted: false
          })
          if (inCloud) cloudNames.delete(key)
        }
      }
    }

    // Add cloud-only items that aren't in the project
    for (const ci of cloudNames.values()) {
      items.push(ci)
    }

    return items
  }

  // Copy items from sync repo to a project
  async fetchToProject(projectPath: string): Promise<void> {
    const skillsSrc = path.join(this.syncDir, 'skills')
    const mcpSrc = path.join(this.syncDir, 'mcp-configs')
    const skillsDst = path.join(projectPath, '.claude', 'skills')
    const mcpDst = path.join(projectPath, '.claude', 'mcp-configs')

    await fs.mkdir(skillsDst, { recursive: true })
    await fs.mkdir(mcpDst, { recursive: true })

    if (await this.dirExists(skillsSrc)) {
      await this.copyDir(skillsSrc, skillsDst)
    }

    if (await this.dirExists(mcpSrc)) {
      await this.copyDir(mcpSrc, mcpDst)
    }
  }

  // Copy a specific item from project to sync repo
  async pushFromProject(
    projectPath: string,
    itemPath: string,
    type: 'skill' | 'mcp'
  ): Promise<void> {
    const subdir = type === 'skill' ? 'skills' : 'mcp-configs'
    const destDir = path.join(this.syncDir, subdir)
    await fs.mkdir(destDir, { recursive: true })

    const fileName = path.basename(itemPath)
    const srcPath = path.isAbsolute(itemPath)
      ? itemPath
      : path.join(projectPath, '.claude', subdir, itemPath)
    const destPath = path.join(destDir, fileName)

    await fs.copyFile(srcPath, destPath)
  }

  // Copy all items from project to sync repo
  async pushAllFromProject(projectPath: string): Promise<void> {
    const skillsSrc = path.join(projectPath, '.claude', 'skills')
    const mcpSrc = path.join(projectPath, '.claude', 'mcp-configs')
    const skillsDst = path.join(this.syncDir, 'skills')
    const mcpDst = path.join(this.syncDir, 'mcp-configs')

    await fs.mkdir(skillsDst, { recursive: true })
    await fs.mkdir(mcpDst, { recursive: true })

    if (await this.dirExists(skillsSrc)) {
      await this.copyDir(skillsSrc, skillsDst)
    }

    if (await this.dirExists(mcpSrc)) {
      await this.copyDir(mcpSrc, mcpDst)
    }
  }

  // Helpers
  private async dirExists(dirPath: string): Promise<boolean> {
    try {
      const stat = await fs.stat(dirPath)
      return stat.isDirectory()
    } catch {
      return false
    }
  }

  private async isGitRepo(dirPath: string): Promise<boolean> {
    try {
      await execFileAsync('git', ['-C', dirPath, 'rev-parse', '--is-inside-work-tree'])
      return true
    } catch {
      return false
    }
  }

  private async copyDir(src: string, dest: string): Promise<void> {
    const entries = await fs.readdir(src, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isFile()) {
        await fs.copyFile(path.join(src, entry.name), path.join(dest, entry.name))
      }
    }
  }
}
