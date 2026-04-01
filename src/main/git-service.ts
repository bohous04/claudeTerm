import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

export interface GitFileChange {
  path: string
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
  staged: boolean
}

export interface GitStatus {
  branch: string
  changes: GitFileChange[]
  ahead: number
  behind: number
}

export class GitService {
  private async exec(args: string[], cwd: string): Promise<string> {
    const { stdout } = await execFileAsync('git', args, { cwd, maxBuffer: 10 * 1024 * 1024 })
    return stdout
  }

  async isGitRepo(cwd: string): Promise<boolean> {
    try {
      await this.exec(['rev-parse', '--is-inside-work-tree'], cwd)
      return true
    } catch {
      return false
    }
  }

  async getStatus(cwd: string): Promise<GitStatus> {
    const output = await this.exec(['status', '--porcelain=v1', '-b'], cwd)
    const lines = output.split('\n').filter((l) => l.length > 0)

    let branch = ''
    let ahead = 0
    let behind = 0
    const changes: GitFileChange[] = []

    for (const line of lines) {
      // Branch header line: ## branch...tracking [ahead N, behind N]
      if (line.startsWith('## ')) {
        const branchLine = line.slice(3)
        const dotIndex = branchLine.indexOf('...')
        if (dotIndex !== -1) {
          branch = branchLine.slice(0, dotIndex)
        } else {
          // No tracking branch — just the branch name (may have extra info after space)
          branch = branchLine.split(' ')[0]
        }

        const aheadMatch = branchLine.match(/\[.*?ahead (\d+)/)
        const behindMatch = branchLine.match(/\[.*?behind (\d+)/)
        if (aheadMatch) ahead = parseInt(aheadMatch[1], 10)
        if (behindMatch) behind = parseInt(behindMatch[1], 10)
        continue
      }

      // File status lines: XY path or XY orig -> path
      const indexStatus = line[0]
      const workStatus = line[1]
      const filePath = line.slice(3).split(' -> ').pop()!.trim()

      // Staged changes (index column)
      if (indexStatus !== ' ' && indexStatus !== '?') {
        changes.push({
          path: filePath,
          status: this.parseStatusChar(indexStatus),
          staged: true
        })
      }

      // Unstaged changes (work-tree column)
      if (workStatus !== ' ' && workStatus !== '?') {
        changes.push({
          path: filePath,
          status: this.parseStatusChar(workStatus),
          staged: false
        })
      }

      // Untracked files — expand directories to individual files
      if (indexStatus === '?' && workStatus === '?') {
        if (filePath.endsWith('/')) {
          // It's a directory — list files inside it
          try {
            const filesOutput = await this.exec(['ls-files', '--others', '--exclude-standard', filePath], cwd)
            const files = filesOutput.trim().split('\n').filter(Boolean)
            for (const f of files) {
              changes.push({ path: f, status: 'untracked', staged: false })
            }
          } catch {
            changes.push({ path: filePath, status: 'untracked', staged: false })
          }
        } else {
          changes.push({ path: filePath, status: 'untracked', staged: false })
        }
      }
    }

    return { branch, changes, ahead, behind }
  }

  async getDiff(cwd: string, filePath: string, staged: boolean): Promise<string> {
    try {
      const args = staged
        ? ['diff', '--cached', '--', filePath]
        : ['diff', '--', filePath]
      const result = await this.exec(args, cwd)
      if (result.trim()) return result

      // No diff — might be an untracked or new file. Show full content as additions.
      const fs = await import('fs/promises')
      const path = await import('path')
      const fullPath = path.join(cwd, filePath)
      const content = await fs.readFile(fullPath, 'utf-8')
      const lines = content.split('\n')
      const header = `diff --git a/${filePath} b/${filePath}\nnew file mode 100644\n--- /dev/null\n+++ b/${filePath}\n`
      const hunk = `@@ -0,0 +1,${lines.length} @@\n` + lines.map((l) => `+${l}`).join('\n') + '\n'
      return header + hunk
    } catch {
      return ''
    }
  }

  async stage(cwd: string, filePath: string): Promise<void> {
    await this.exec(['add', '--', filePath], cwd)
  }

  async unstage(cwd: string, filePath: string): Promise<void> {
    await this.exec(['reset', 'HEAD', '--', filePath], cwd)
  }

  async commit(cwd: string, message: string): Promise<void> {
    await this.exec(['commit', '-m', message], cwd)
  }

  async push(cwd: string): Promise<void> {
    await this.exec(['push'], cwd)
  }

  async pull(cwd: string): Promise<void> {
    await this.exec(['pull'], cwd)
  }

  async discard(cwd: string, filePath: string): Promise<void> {
    // Check if it's an untracked file
    try {
      await this.exec(['ls-files', '--error-unmatch', filePath], cwd)
      // Tracked file — checkout to discard
      await this.exec(['checkout', '--', filePath], cwd)
    } catch {
      // Untracked file — remove it
      const path = await import('path')
      const fs = await import('fs/promises')
      await fs.unlink(path.join(cwd, filePath))
    }
  }

  // Apply a patch string via stdin to stage a hunk
  async stageHunk(cwd: string, patch: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = execFile('git', ['apply', '--cached', '--unidiff-zero', '-'], { cwd }, (err) => {
        if (err) reject(err)
        else resolve()
      })
      proc.stdin?.write(patch)
      proc.stdin?.end()
    })
  }

  // Apply a reverse patch to discard a hunk
  async discardHunk(cwd: string, patch: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = execFile('git', ['apply', '--reverse', '--unidiff-zero', '-'], { cwd }, (err) => {
        if (err) reject(err)
        else resolve()
      })
      proc.stdin?.write(patch)
      proc.stdin?.end()
    })
  }

  async getBranch(cwd: string): Promise<string> {
    const output = await this.exec(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
    return output.trim()
  }

  async listBranches(cwd: string): Promise<{ name: string; current: boolean; remote: boolean }[]> {
    const output = await this.exec(['branch', '-a', '--no-color'], cwd)
    const branches: { name: string; current: boolean; remote: boolean }[] = []
    const seen = new Set<string>()
    for (const line of output.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      const current = line.startsWith('*')
      const name = trimmed.replace(/^\*\s+/, '')
      // Skip detached HEAD indicators
      if (name.startsWith('(')) continue
      const remote = name.startsWith('remotes/')
      // For remote branches, strip the remotes/origin/ prefix and skip HEAD pointer
      if (remote) {
        if (name.includes('/HEAD')) continue
        const shortName = name.replace(/^remotes\/[^/]+\//, '')
        if (seen.has(shortName)) continue
        seen.add(shortName)
        branches.push({ name: shortName, current: false, remote: true })
      } else {
        seen.add(name)
        branches.push({ name, current, remote: false })
      }
    }
    return branches
  }

  async checkout(cwd: string, branch: string, create: boolean = false): Promise<void> {
    const args = create ? ['checkout', '-b', branch] : ['checkout', branch]
    await this.exec(args, cwd)
  }

  private parseStatusChar(char: string): GitFileChange['status'] {
    switch (char) {
      case 'M': return 'modified'
      case 'A': return 'added'
      case 'D': return 'deleted'
      case 'R': return 'renamed'
      default: return 'modified'
    }
  }
}
