import { execFile } from 'child_process'
import { promisify } from 'util'
import fs from 'fs/promises'
import path from 'path'
import os from 'os'

const execFileAsync = promisify(execFile)

export interface RepoInfo {
  name: string
  fullName: string // owner/repo
  cloneUrl: string
  description: string
  language: string | null
  size: number // KB
  isPrivate: boolean
  updatedAt: string
  // Local state
  localPath: string | null
  isCloned: boolean
  lastUsed: number | null // timestamp
  hasLocalChanges: boolean
}

interface GitHubRepo {
  name: string
  full_name: string
  clone_url: string
  description: string | null
  language: string | null
  size: number
  private: boolean
  updated_at: string
}

export class RepoManager {
  private reposDir: string
  private lastUsedFile: string

  constructor() {
    this.reposDir = path.join(os.homedir(), 'ClaudeTerm', 'repos')
    this.lastUsedFile = path.join(os.homedir(), '.claudeterm', 'last-used.json')
  }

  setReposDir(dir: string): void {
    this.reposDir = dir
  }

  // Fetch repos from GitHub API using personal access token
  async fetchGitHubRepos(token: string): Promise<RepoInfo[]> {
    const allRepos: GitHubRepo[] = []
    let url: string | null = 'https://api.github.com/user/repos?per_page=100&sort=updated&type=all'

    while (url) {
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'ClaudeTerm'
        }
      })

      if (!response.ok) {
        throw new Error(`GitHub API error: ${response.status} ${response.statusText}`)
      }

      const repos: GitHubRepo[] = await response.json()
      allRepos.push(...repos)

      // Check for pagination via Link header
      const linkHeader = response.headers.get('Link')
      url = this.parseNextLink(linkHeader)
    }

    const lastUsedTimes = await this.getLastUsedTimes()

    const repoInfos: RepoInfo[] = await Promise.all(
      allRepos.map(async (repo) => {
        const localPath = path.join(this.reposDir, repo.name)
        const isCloned = await this.isDirectory(localPath)
        let hasLocalChanges = false
        if (isCloned) {
          hasLocalChanges = await this.hasChanges(localPath)
        }

        return {
          name: repo.name,
          fullName: repo.full_name,
          cloneUrl: repo.clone_url,
          description: repo.description || '',
          language: repo.language,
          size: repo.size,
          isPrivate: repo.private,
          updatedAt: repo.updated_at,
          localPath: isCloned ? localPath : null,
          isCloned,
          lastUsed: lastUsedTimes[localPath] || null,
          hasLocalChanges
        }
      })
    )

    return repoInfos
  }

  // Get locally cloned repos
  async getLocalRepos(): Promise<RepoInfo[]> {
    await this.ensureDir(this.reposDir)

    const entries = await fs.readdir(this.reposDir, { withFileTypes: true })
    const lastUsedTimes = await this.getLastUsedTimes()
    const repos: RepoInfo[] = []

    for (const entry of entries) {
      if (!entry.isDirectory()) continue

      const repoPath = path.join(this.reposDir, entry.name)
      const isGitRepo = await this.isDirectory(path.join(repoPath, '.git'))
      if (!isGitRepo) continue

      let fullName = entry.name
      let cloneUrl = ''
      try {
        const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin'], {
          cwd: repoPath
        })
        cloneUrl = stdout.trim()
        // Extract owner/repo from clone URL
        const match = cloneUrl.match(/github\.com[:/](.+?)(?:\.git)?$/)
        if (match) {
          fullName = match[1]
        }
      } catch {
        // No remote configured
      }

      const hasLocalChanges = await this.hasChanges(repoPath)

      repos.push({
        name: entry.name,
        fullName,
        cloneUrl,
        description: '',
        language: null,
        size: 0,
        isPrivate: false,
        updatedAt: '',
        localPath: repoPath,
        isCloned: true,
        lastUsed: lastUsedTimes[repoPath] || null,
        hasLocalChanges
      })
    }

    return repos
  }

  // Clone a repo
  async cloneRepo(cloneUrl: string, name: string): Promise<string> {
    await this.ensureDir(this.reposDir)

    const targetPath = path.join(this.reposDir, name)
    await execFileAsync('git', ['clone', cloneUrl, targetPath])
    await this.updateLastUsed(targetPath)

    return targetPath
  }

  // Delete a local repo
  async deleteRepo(localPath: string): Promise<void> {
    // Safety check: only allow deleting repos inside our managed directory
    const resolved = path.resolve(localPath)
    if (!resolved.startsWith(this.reposDir)) {
      throw new Error('Cannot delete repos outside the managed directory')
    }

    await fs.rm(resolved, { recursive: true, force: true })
  }

  // Track last used time
  async updateLastUsed(repoPath: string): Promise<void> {
    const times = await this.getLastUsedTimes()
    times[repoPath] = Date.now()

    await this.ensureDir(path.dirname(this.lastUsedFile))
    await fs.writeFile(this.lastUsedFile, JSON.stringify(times, null, 2), 'utf-8')
  }

  // Get last used times
  async getLastUsedTimes(): Promise<Record<string, number>> {
    try {
      const data = await fs.readFile(this.lastUsedFile, 'utf-8')
      return JSON.parse(data)
    } catch {
      return {}
    }
  }

  // Check if repo has uncommitted changes
  async hasChanges(repoPath: string): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync('git', ['status', '--porcelain'], {
        cwd: repoPath
      })
      return stdout.trim().length > 0
    } catch {
      return false
    }
  }

  // Get repos base directory
  getReposDir(): string {
    return this.reposDir
  }

  // Open repo in external editor
  async openInExternal(localPath: string, editor: 'vscode' | 'cursor'): Promise<void> {
    const command = editor === 'vscode' ? 'code' : 'cursor'
    await execFileAsync(command, [localPath])
  }

  // --- Private helpers ---

  private parseNextLink(linkHeader: string | null): string | null {
    if (!linkHeader) return null

    const links = linkHeader.split(',')
    for (const link of links) {
      const match = link.match(/<([^>]+)>;\s*rel="next"/)
      if (match) {
        return match[1]
      }
    }
    return null
  }

  private async isDirectory(dirPath: string): Promise<boolean> {
    try {
      const stat = await fs.stat(dirPath)
      return stat.isDirectory()
    } catch {
      return false
    }
  }

  private async ensureDir(dirPath: string): Promise<void> {
    await fs.mkdir(dirPath, { recursive: true })
  }
}
