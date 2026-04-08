import { execFile } from 'child_process'
import { promisify } from 'util'
import fs from 'fs/promises'
import path from 'path'
import os from 'os'

const execFileAsync = promisify(execFile)

export type SyncItemType = 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin'

export interface SyncItem {
  name: string
  path: string
  type: SyncItemType
  source: 'local' | 'cloud' | 'both'
  lastModified: number
  conflicted: boolean
}

const SYNC_DIRS: Record<SyncItemType, { cloud: string; local: string }> = {
  skill: { cloud: 'skills', local: 'skills' },
  mcp: { cloud: 'mcp-configs', local: 'mcp-configs' },
  agent: { cloud: 'agents', local: 'agents' },
  hook: { cloud: 'hooks', local: 'hooks' },
  plugin: { cloud: 'plugins', local: 'plugins' },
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
    for (const dirs of Object.values(SYNC_DIRS)) {
      await fs.mkdir(path.join(this.syncDir, dirs.cloud), { recursive: true })
    }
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

  // List all items from sync repo
  async listCloud(): Promise<SyncItem[]> {
    const items: SyncItem[] = []

    for (const [type, dirs] of Object.entries(SYNC_DIRS) as [SyncItemType, { cloud: string }][]) {
      const dir = path.join(this.syncDir, dirs.cloud)
      if (await this.dirExists(dir)) {
        const entries = await fs.readdir(dir, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.isFile()) {
            const fullPath = path.join(dir, entry.name)
            const stat = await fs.stat(fullPath)
            items.push({
              name: entry.name,
              path: fullPath,
              type,
              source: 'cloud',
              lastModified: stat.mtimeMs,
              conflicted: false
            })
          }
        }
      }
    }

    return items
  }

  // List items from a project's .claude directory
  async listProject(projectPath: string): Promise<SyncItem[]> {
    const items: SyncItem[] = []

    // Load cloud items to determine source
    const cloudItems = await this.listCloud()
    const cloudNames = new Map<string, SyncItem>()
    for (const ci of cloudItems) {
      cloudNames.set(`${ci.type}:${ci.name}`, ci)
    }

    for (const [type, dirs] of Object.entries(SYNC_DIRS) as [SyncItemType, { local: string }][]) {
      const dir = path.join(projectPath, '.claude', dirs.local)
      if (await this.dirExists(dir)) {
        const entries = await fs.readdir(dir, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.isFile()) {
            const fullPath = path.join(dir, entry.name)
            const stat = await fs.stat(fullPath)
            const key = `${type}:${entry.name}`
            const inCloud = cloudNames.has(key)
            items.push({
              name: entry.name,
              path: fullPath,
              type,
              source: inCloud ? 'both' : 'local',
              lastModified: stat.mtimeMs,
              conflicted: false
            })
            if (inCloud) cloudNames.delete(key)
          }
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
    for (const dirs of Object.values(SYNC_DIRS)) {
      const src = path.join(this.syncDir, dirs.cloud)
      const dst = path.join(projectPath, '.claude', dirs.local)
      await fs.mkdir(dst, { recursive: true })
      if (await this.dirExists(src)) {
        await this.copyDir(src, dst)
      }
    }
  }

  // Copy a specific item from project to sync repo
  async pushFromProject(
    projectPath: string,
    itemPath: string,
    type: SyncItemType
  ): Promise<void> {
    const dirs = SYNC_DIRS[type]
    const destDir = path.join(this.syncDir, dirs.cloud)
    await fs.mkdir(destDir, { recursive: true })

    const srcPath = path.isAbsolute(itemPath)
      ? itemPath
      : path.join(projectPath, '.claude', dirs.local, itemPath)

    // For plugins, extract metadata from installed_plugins.json
    if (type === 'plugin') {
      const pluginId = path.basename(itemPath).replace(/\.json$/, '')
      await this.extractPluginToSync(pluginId, destDir)
      return
    }

    // For MCPs sourced from ~/.claude.json, extract just that MCP's config
    if (type === 'mcp' && srcPath.endsWith('.claude.json')) {
      const mcpName = path.basename(itemPath).replace(/\.json$/, '')
      await this.extractMcpToSync(mcpName, destDir)
      return
    }

    // For skill files like SKILL.md inside a named directory, use the directory name
    let fileName = path.basename(srcPath)
    if (fileName === 'SKILL.md') {
      const skillName = path.basename(path.dirname(srcPath))
      fileName = `${skillName}.md`
    }

    const destPath = path.join(destDir, fileName)
    await fs.copyFile(srcPath, destPath)
  }

  // Remove an item from the sync repo
  async removeFromSync(type: SyncItemType, name: string): Promise<void> {
    const dirs = SYNC_DIRS[type]
    const filePath = path.join(this.syncDir, dirs.cloud, name)
    await fs.rm(filePath, { recursive: true, force: true })
  }

  // Extract a single MCP server config from ~/.claude.json and save to sync
  async extractMcpToSync(mcpName: string, destDir: string): Promise<void> {
    const claudeJsonPath = path.join(os.homedir(), '.claude.json')
    const raw = await fs.readFile(claudeJsonPath, 'utf-8')
    const claudeJson = JSON.parse(raw)
    const mcpConfig = claudeJson?.mcpServers?.[mcpName]
    if (!mcpConfig) throw new Error(`MCP "${mcpName}" not found in ~/.claude.json`)
    const destPath = path.join(destDir, `${mcpName}.json`)
    await fs.writeFile(destPath, JSON.stringify(mcpConfig, null, 2) + '\n')
  }

  // Extract plugin metadata from installed_plugins.json and save to sync
  async extractPluginToSync(pluginId: string, destDir: string): Promise<void> {
    const claudeDir = path.join(os.homedir(), '.claude')
    const installedPath = path.join(claudeDir, 'plugins', 'installed_plugins.json')
    const raw = await fs.readFile(installedPath, 'utf-8')
    const installed = JSON.parse(raw)

    const installArr = installed.plugins?.[pluginId]
    if (!installArr || installArr.length === 0) {
      throw new Error(`Plugin "${pluginId}" not found in installed_plugins.json`)
    }

    const installInfo = installArr[0]
    const [name, marketplace] = pluginId.split('@')

    // Read plugin.json for description/author if available
    let pluginMeta: Record<string, unknown> = {}
    try {
      const pluginJsonPath = path.join(installInfo.installPath, '.claude-plugin', 'plugin.json')
      const metaRaw = await fs.readFile(pluginJsonPath, 'utf-8')
      pluginMeta = JSON.parse(metaRaw)
    } catch { /* optional enrichment */ }

    const syncData = {
      pluginId,
      name,
      marketplace: marketplace || 'unknown',
      version: installInfo.version || 'unknown',
      gitCommitSha: installInfo.gitCommitSha || null,
      description: pluginMeta.description || null,
      author: pluginMeta.author || null,
      syncedAt: new Date().toISOString(),
    }

    const destPath = path.join(destDir, `${pluginId}.json`)
    await fs.writeFile(destPath, JSON.stringify(syncData, null, 2) + '\n')
  }

  // Copy all items from project to sync repo
  async pushAllFromProject(projectPath: string): Promise<void> {
    for (const dirs of Object.values(SYNC_DIRS)) {
      const src = path.join(projectPath, '.claude', dirs.local)
      const dst = path.join(this.syncDir, dirs.cloud)
      await fs.mkdir(dst, { recursive: true })
      if (await this.dirExists(src)) {
        await this.copyDir(src, dst)
      }
    }
  }

  // List items from local Claude Code user config (~/.claude/)
  async listLocalClaudeConfig(): Promise<{ name: string; type: 'skill' | 'mcp' | 'hook' | 'plugin'; path: string }[]> {
    const items: { name: string; type: 'skill' | 'mcp' | 'hook' | 'plugin'; path: string }[] = []
    const claudeDir = path.join(os.homedir(), '.claude')

    // Skills: ~/.claude/skills/<name>/SKILL.md
    const skillsDir = path.join(claudeDir, 'skills')
    if (await this.dirExists(skillsDir)) {
      const entries = await fs.readdir(skillsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          const skillFile = path.join(skillsDir, entry.name, 'SKILL.md')
          try {
            await fs.access(skillFile)
            items.push({ name: entry.name, type: 'skill', path: skillFile })
          } catch {
            // No SKILL.md, skip
          }
        }
      }
    }

    // Hooks: ~/.claude/settings.json → hooks
    const settingsPath = path.join(claudeDir, 'settings.json')
    try {
      const raw = await fs.readFile(settingsPath, 'utf-8')
      const settings = JSON.parse(raw)
      if (settings.hooks && typeof settings.hooks === 'object') {
        for (const hookEvent of Object.keys(settings.hooks)) {
          items.push({ name: hookEvent, type: 'hook', path: settingsPath })
        }
      }
    } catch {
      // No settings or parse error
    }

    // MCPs: user-configured MCP servers from ~/.claude.json → mcpServers
    const claudeJsonPath = path.join(os.homedir(), '.claude.json')
    try {
      const raw = await fs.readFile(claudeJsonPath, 'utf-8')
      const claudeJson = JSON.parse(raw)
      if (claudeJson.mcpServers && typeof claudeJson.mcpServers === 'object') {
        for (const mcpName of Object.keys(claudeJson.mcpServers)) {
          items.push({ name: mcpName, type: 'mcp', path: claudeJsonPath })
        }
      }
    } catch {
      // No ~/.claude.json or parse error
    }

    // Plugins: installed Claude Code plugins
    const installedPath = path.join(claudeDir, 'plugins', 'installed_plugins.json')
    try {
      const raw = await fs.readFile(installedPath, 'utf-8')
      const installed = JSON.parse(raw)
      if (installed.plugins && typeof installed.plugins === 'object') {
        for (const pluginId of Object.keys(installed.plugins)) {
          const installArr = installed.plugins[pluginId] as unknown[]
          if (!installArr || installArr.length === 0) continue
          items.push({ name: pluginId, type: 'plugin', path: installedPath })
        }
      }
    } catch {
      // No installed plugins
    }

    return items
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
