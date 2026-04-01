import { spawn, IPty } from 'node-pty'
import os from 'os'

interface PtySession {
  pty: IPty
  onDataDisposable: { dispose: () => void }
}

export class PtyManager {
  private sessions: Map<string, PtySession> = new Map()

  getDefaultShell(): string {
    if (os.platform() === 'win32') {
      return 'powershell.exe'
    }
    return process.env.SHELL || '/bin/zsh'
  }

  create(
    id: string,
    cols: number,
    rows: number,
    cwd?: string,
    onData?: (data: string) => void,
    onExit?: (exitCode: number) => void,
    containerId?: string
  ): void {
    if (this.sessions.has(id)) {
      this.destroy(id)
    }

    let pty: IPty
    if (containerId) {
      // Spawn shell inside the Docker container
      pty = spawn('docker', [
        'exec', '-it',
        '-e', `COLUMNS=${cols}`,
        '-e', `LINES=${rows}`,
        '-e', 'TERM=xterm-256color',
        containerId,
        '/bin/bash', '-l'
      ], {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: os.homedir(),
        env: process.env as Record<string, string>
      })
    } else {
      const shell = this.getDefaultShell()
      pty = spawn(shell, [], {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: cwd || os.homedir(),
        env: process.env as Record<string, string>
      })
    }

    // Inject container aliases and cd to workspace after shell starts
    if (containerId) {
      const projectName = cwd ? cwd.split('/').pop() : ''
      const workDir = projectName ? `/workspaces/${projectName}` : ''
      setTimeout(() => {
        const cmds = [
          "alias cc='su -l claudeuser -c \"claude --dangerously-skip-permissions\"'",
          ...(workDir ? [`cd ${workDir} 2>/dev/null`] : []),
          'clear'
        ]
        pty.write(cmds.join('\n') + '\n')
      }, 500)
    }

    const onDataDisposable = pty.onData((data) => {
      onData?.(data)
    })

    pty.onExit(({ exitCode }) => {
      onExit?.(exitCode)
      this.sessions.delete(id)
    })

    this.sessions.set(id, { pty, onDataDisposable })
  }

  write(id: string, data: string): void {
    this.sessions.get(id)?.pty.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    try {
      this.sessions.get(id)?.pty.resize(cols, rows)
    } catch {
      // Ignore resize errors (terminal might be closing)
    }
  }

  destroy(id: string): void {
    const session = this.sessions.get(id)
    if (session) {
      session.onDataDisposable.dispose()
      session.pty.kill()
      this.sessions.delete(id)
    }
  }

  destroyAll(): void {
    for (const id of this.sessions.keys()) {
      this.destroy(id)
    }
  }
}
