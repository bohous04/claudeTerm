import { execFile } from 'child_process'
import { promisify } from 'util'
import { randomUUID } from 'crypto'
import path from 'path'

const execFileAsync = promisify(execFile)

export interface WorktreeSession {
  id: string
  name: string
  branch: string
  worktreePath: string
  projectPath: string
  containerId: string
  terminalId: string | null // null when dormant
  status: 'active' | 'dormant'
  createdAt: number
}

export interface ResolveResult {
  success: boolean
  conflicts?: string[]
}

export class WorktreeManager {
  private sessions: Map<string, WorktreeSession> = new Map()

  private async dockerExec(containerId: string, cmd: string[], timeout = 30000): Promise<{ stdout: string; stderr: string }> {
    return execFileAsync('docker', ['exec', containerId, ...cmd], { timeout })
  }

  private getWorkspacePath(projectPath: string): string {
    const name = path.basename(projectPath)
    return `/workspaces/${name}`
  }

  async create(containerId: string, projectPath: string, name: string): Promise<WorktreeSession> {
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
      throw new Error(`Invalid session name: "${name}". Use only letters, numbers, dots, dashes, or underscores.`)
    }
    const worktreePath = `/workspaces/.worktrees/${name}`
    const branch = `cc/${name}`
    const workspacePath = this.getWorkspacePath(projectPath)

    await this.dockerExec(containerId, [
      'git', '-C', workspacePath,
      'worktree', 'add', worktreePath, '-b', branch
    ])

    const session: WorktreeSession = {
      id: randomUUID(),
      name,
      branch,
      worktreePath,
      projectPath,
      containerId,
      terminalId: null,
      status: 'dormant',
      createdAt: Date.now()
    }

    this.sessions.set(session.id, session)
    return session
  }

  async list(containerId: string, projectPath: string): Promise<WorktreeSession[]> {
    const workspacePath = this.getWorkspacePath(projectPath)

    let porcelain = ''
    try {
      const { stdout } = await this.dockerExec(containerId, [
        'git', '-C', workspacePath, 'worktree', 'list', '--porcelain'
      ])
      porcelain = stdout
    } catch {
      return [...this.sessions.values()].filter(s => s.projectPath === projectPath && s.containerId === containerId)
    }

    const gitWorktrees = new Set<string>()

    const blocks = porcelain.split('\n\n').filter(b => b.trim())
    for (const block of blocks) {
      const lines = block.trim().split('\n')
      let worktreeLine = ''
      let branchLine = ''

      for (const line of lines) {
        if (line.startsWith('worktree ')) worktreeLine = line
        if (line.startsWith('branch ')) branchLine = line
      }

      const wtPath = worktreeLine.slice('worktree '.length).trim()
      const branchRef = branchLine.slice('branch '.length).trim()

      if (
        wtPath.startsWith('/workspaces/.worktrees/') &&
        branchRef.startsWith('refs/heads/cc/')
      ) {
        gitWorktrees.add(wtPath)
      }
    }

    const existingForProject = new Map<string, WorktreeSession>()
    for (const [, session] of this.sessions) {
      if (session.projectPath === projectPath && session.containerId === containerId) {
        existingForProject.set(session.worktreePath, session)
      }
    }

    for (const wtPath of gitWorktrees) {
      if (!existingForProject.has(wtPath)) {
        const namePart = wtPath.slice('/workspaces/.worktrees/'.length)
        const session: WorktreeSession = {
          id: randomUUID(),
          name: namePart,
          branch: `cc/${namePart}`,
          worktreePath: wtPath,
          projectPath,
          containerId,
          terminalId: null,
          status: 'dormant',
          createdAt: Date.now()
        }
        this.sessions.set(session.id, session)
        existingForProject.set(wtPath, session)
      }
    }

    for (const [wtPath, session] of existingForProject) {
      if (!gitWorktrees.has(wtPath)) {
        this.sessions.delete(session.id)
        existingForProject.delete(wtPath)
      }
    }

    return [...existingForProject.values()]
  }

  setActive(sessionId: string, terminalId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    session.status = 'active'
    session.terminalId = terminalId
  }

  setDormant(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    session.status = 'dormant'
    session.terminalId = null
  }

  getSession(sessionId: string): WorktreeSession | undefined {
    return this.sessions.get(sessionId)
  }

  getSessionByTerminalId(terminalId: string): WorktreeSession | undefined {
    for (const session of this.sessions.values()) {
      if (session.terminalId === terminalId) return session
    }
    return undefined
  }

  async remove(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return

    const { containerId, worktreePath, branch } = session
    const workspacePath = this.getWorkspacePath(session.projectPath)

    try {
      await this.dockerExec(containerId, [
        'git', '-C', workspacePath, 'worktree', 'remove', '--force', worktreePath
      ])
    } catch { /* worktree may already be gone */ }

    try {
      await this.dockerExec(containerId, [
        'git', '-C', workspacePath, 'branch', '-D', branch
      ])
    } catch { /* branch may already be gone */ }

    this.sessions.delete(sessionId)
  }

  async resolve(sessionId: string, action: 'keep' | 'discard' | 'stash' | 'merge' | 'rebase'): Promise<ResolveResult> {
    const session = this.sessions.get(sessionId)
    if (!session) return { success: false }

    const { containerId, worktreePath, branch, projectPath } = session
    const workspacePath = this.getWorkspacePath(projectPath)

    switch (action) {
      case 'keep': {
        this.setDormant(sessionId)
        return { success: true }
      }

      case 'discard': {
        await this.remove(sessionId)
        return { success: true }
      }

      case 'stash': {
        // Commit all changes on the worktree branch so they survive worktree removal
        await this.dockerExec(containerId, [
          'git', '-C', worktreePath, 'add', '-A'
        ])
        await this.dockerExec(containerId, [
          'git', '-C', worktreePath, 'commit', '--allow-empty', '-m', `cctree: stash ${session.name}`
        ])
        // Remove worktree but keep the branch (changes preserved as commits)
        try {
          await this.dockerExec(containerId, [
            'git', '-C', workspacePath, 'worktree', 'remove', worktreePath, '--force'
          ])
        } catch { /* worktree may already be gone */ }
        this.sessions.delete(sessionId)
        return { success: true }
      }

      case 'merge': {
        try {
          await this.dockerExec(containerId, [
            'git', '-C', workspacePath, 'merge', branch
          ])
          await this.remove(sessionId)
          return { success: true }
        } catch {
          const conflicts = await this.getConflictedFiles(containerId, workspacePath)
          try {
            await this.dockerExec(containerId, [
              'git', '-C', workspacePath, 'merge', '--abort'
            ])
          } catch { /* ignore */ }
          return { success: false, conflicts }
        }
      }

      case 'rebase': {
        const mainBranch = await this.getMainBranch(containerId, workspacePath)
        try {
          await this.dockerExec(containerId, [
            'git', '-C', worktreePath, 'rebase', mainBranch
          ])
          await this.dockerExec(containerId, [
            'git', '-C', workspacePath, 'merge', '--ff-only', branch
          ])
          await this.remove(sessionId)
          return { success: true }
        } catch {
          const conflicts = await this.getConflictedFiles(containerId, worktreePath)
          try {
            await this.dockerExec(containerId, [
              'git', '-C', worktreePath, 'rebase', '--abort'
            ])
          } catch { /* ignore */ }
          return { success: false, conflicts }
        }
      }

      default:
        return { success: false }
    }
  }

  async getAheadCount(containerId: string, projectPath: string, branch: string): Promise<number> {
    const workspacePath = this.getWorkspacePath(projectPath)
    try {
      const mainBranch = await this.getMainBranch(containerId, workspacePath)
      const { stdout } = await this.dockerExec(containerId, [
        'git', '-C', workspacePath, 'rev-list', '--count', `${mainBranch}..${branch}`
      ])
      return parseInt(stdout.trim(), 10) || 0
    } catch {
      return 0
    }
  }

  listProjects(): { projectPath: string; projectName: string; containerId: string }[] {
    const seen = new Map<string, { projectPath: string; projectName: string; containerId: string }>()
    for (const session of this.sessions.values()) {
      if (!seen.has(session.projectPath)) {
        seen.set(session.projectPath, {
          projectPath: session.projectPath,
          projectName: session.projectPath.split('/').pop() || 'project',
          containerId: session.containerId
        })
      }
    }
    return [...seen.values()]
  }

  private async getMainBranch(containerId: string, workspacePath: string): Promise<string> {
    try {
      const { stdout } = await this.dockerExec(containerId, [
        'git', '-C', workspacePath, 'symbolic-ref', 'refs/remotes/origin/HEAD'
      ])
      const ref = stdout.trim()
      return ref.split('/').pop() || 'main'
    } catch {
      try {
        await this.dockerExec(containerId, [
          'git', '-C', workspacePath, 'rev-parse', '--verify', 'main'
        ])
        return 'main'
      } catch {
        return 'master'
      }
    }
  }

  private async getConflictedFiles(containerId: string, cwd: string): Promise<string[]> {
    try {
      const { stdout } = await this.dockerExec(containerId, [
        'git', '-C', cwd, 'diff', '--name-only', '--diff-filter=U'
      ])
      return stdout.trim().split('\n').filter(Boolean)
    } catch {
      return []
    }
  }
}
