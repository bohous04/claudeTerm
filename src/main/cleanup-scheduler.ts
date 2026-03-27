import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { RepoManager } from './repo-manager'
import { ConfigService } from './config-service'

const execFileAsync = promisify(execFile)

export interface CleanupCandidate {
  name: string
  localPath: string
  lastUsed: number
  daysSinceUse: number
  hasChanges: boolean
  changeSummary: string | null  // Claude Code summary
  sizeGB: number
  skippedReason: string | null  // 'too_large' | null
}

export class CleanupScheduler {
  private intervalId: NodeJS.Timeout | null = null
  private repoManager: RepoManager
  private configService: ConfigService
  private onNotify: ((candidates: CleanupCandidate[]) => void) | null = null

  constructor(repoManager: RepoManager, configService: ConfigService) {
    this.repoManager = repoManager
    this.configService = configService
  }

  // Start the scheduler (runs check on start, then every 24h)
  start(onNotify: (candidates: CleanupCandidate[]) => void): void {
    this.onNotify = onNotify
    // Run first check after 30 seconds (let app finish loading)
    setTimeout(() => this.runCheck(), 30000)
    // Then run every 24 hours
    this.intervalId = setInterval(() => this.runCheck(), 24 * 60 * 60 * 1000)
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
  }

  async runCheck(): Promise<CleanupCandidate[]> {
    const config = await this.configService.load()
    const thresholdDays = config.cleanupThresholdDays
    const maxSizeGB = config.maxRepoSizeGB
    const lastUsedTimes = await this.repoManager.getLastUsedTimes()
    const reposDir = this.repoManager.getReposDir()

    const candidates: CleanupCandidate[] = []

    try {
      const dirs = await fs.readdir(reposDir)

      for (const dir of dirs) {
        const repoPath = path.join(reposDir, dir)
        const stat = await fs.stat(repoPath)
        if (!stat.isDirectory()) continue

        const lastUsed = lastUsedTimes[repoPath] || stat.mtimeMs
        const daysSinceUse = (Date.now() - lastUsed) / (1000 * 60 * 60 * 24)

        if (daysSinceUse < thresholdDays) continue

        // Calculate repo size
        const sizeGB = await this.getRepoSizeGB(repoPath)

        // Check if too large
        if (sizeGB > maxSizeGB) {
          candidates.push({
            name: dir,
            localPath: repoPath,
            lastUsed,
            daysSinceUse: Math.floor(daysSinceUse),
            hasChanges: false,
            changeSummary: null,
            sizeGB,
            skippedReason: 'too_large'
          })
          continue
        }

        // Check for local changes
        const hasChanges = await this.repoManager.hasChanges(repoPath)

        let changeSummary: string | null = null
        if (hasChanges) {
          changeSummary = await this.getChangeSummary(repoPath)
        }

        candidates.push({
          name: dir,
          localPath: repoPath,
          lastUsed,
          daysSinceUse: Math.floor(daysSinceUse),
          hasChanges,
          changeSummary,
          sizeGB,
          skippedReason: null
        })
      }
    } catch {
      // repos dir may not exist yet
    }

    if (candidates.length > 0 && this.onNotify) {
      this.onNotify(candidates)
    }

    return candidates
  }

  private async getRepoSizeGB(repoPath: string): Promise<number> {
    try {
      const { stdout } = await execFileAsync('du', ['-sk', repoPath])
      const sizeKB = parseInt(stdout.split('\t')[0], 10)
      return sizeKB / (1024 * 1024)  // KB to GB
    } catch {
      return 0
    }
  }

  private async getChangeSummary(repoPath: string): Promise<string> {
    try {
      // Get git diff stat as a simple summary
      const { stdout } = await execFileAsync('git', [
        'diff', '--stat', 'HEAD'
      ], { cwd: repoPath })

      // Also get list of untracked files
      const { stdout: untracked } = await execFileAsync('git', [
        'ls-files', '--others', '--exclude-standard'
      ], { cwd: repoPath })

      const lines: string[] = []
      if (stdout.trim()) {
        const lastLine = stdout.trim().split('\n').pop() || ''
        lines.push(lastLine.trim())
      }
      if (untracked.trim()) {
        const count = untracked.trim().split('\n').length
        lines.push(`${count} untracked file${count > 1 ? 's' : ''}`)
      }

      return lines.join(', ') || 'Local changes detected'
    } catch {
      return 'Local changes detected'
    }
  }

  // Actions
  async keepRepo(repoPath: string): Promise<void> {
    await this.repoManager.updateLastUsed(repoPath)
  }

  async deleteRepo(repoPath: string): Promise<void> {
    await this.repoManager.deleteRepo(repoPath)
  }

  async commitAndDelete(repoPath: string): Promise<void> {
    try {
      await execFileAsync('git', ['add', '-A'], { cwd: repoPath })
      await execFileAsync('git', ['commit', '-m', 'Auto-commit before cleanup by ClaudeTerm'], { cwd: repoPath })
      await execFileAsync('git', ['push'], { cwd: repoPath })
    } catch {
      // Push might fail if no remote, still delete
    }
    await this.repoManager.deleteRepo(repoPath)
  }

  async snoozeRepo(repoPath: string, days: number): Promise<void> {
    // Set last-used to a future time so the repo won't be flagged again until then
    const snoozedTime = Date.now() + (days * 86400000)
    const times = await this.repoManager.getLastUsedTimes()
    times[repoPath] = snoozedTime
    const lastUsedPath = path.join(os.homedir(), '.claudeterm', 'last-used.json')
    await fs.mkdir(path.dirname(lastUsedPath), { recursive: true })
    await fs.writeFile(lastUsedPath, JSON.stringify(times, null, 2), 'utf-8')
  }
}
