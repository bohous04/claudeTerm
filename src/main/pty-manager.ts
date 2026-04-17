import { spawn, IPty } from 'node-pty'
import os from 'os'

export type OscEvent =
  | { type: 'cctree-request'; terminalId: string; pid: string }
  | { type: 'cc-start'; terminalId: string }
  | { type: 'cc-stop'; terminalId: string }
  | { type: 'cc-done'; terminalId: string }

interface PtySession {
  pty: IPty
  onDataDisposable: { dispose: () => void }
}

export class PtyManager {
  private sessions: Map<string, PtySession> = new Map()
  private onOsc: ((event: OscEvent) => void) | null = null

  setOscHandler(handler: (event: OscEvent) => void): void {
    this.onOsc = handler
  }

  getActiveTerminalCount(): number {
    return this.sessions.size
  }

  private parseAndStripOsc(data: string, terminalId: string): string {
    const oscRegex = /\x1b\]7777;([^;]+);([^\x07]*)\x07/g
    let match: RegExpExecArray | null
    while ((match = oscRegex.exec(data)) !== null) {
      const command = match[1]
      const payload = match[2]
      if (command === 'cctree-request') {
        this.onOsc?.({ type: 'cctree-request', terminalId, pid: payload })
      } else if (command === 'cc-start') {
        this.onOsc?.({ type: 'cc-start', terminalId })
      } else if (command === 'cc-stop') {
        this.onOsc?.({ type: 'cc-stop', terminalId })
      } else if (command === 'cc-done') {
        this.onOsc?.({ type: 'cc-done', terminalId })
      }
    }
    return data.replace(/\x1b\]7777;[^;]+;[^\x07]*\x07/g, '')
  }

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
    containerId?: string,
    containerCwd?: string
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

    if (containerId && !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new Error(`Invalid terminal id: ${id}`)
    }

    // Inject container aliases and cd to workspace after shell starts
    if (containerId) {
      const projectName = cwd ? cwd.split('/').pop() : ''
      const workDir = containerCwd || (projectName ? `/workspaces/${projectName}` : '')
      // Shell-escape the path: a directory name could contain metacharacters
      const quotedWorkDir = `'${workDir.replace(/'/g, "'\\''")}'`
      setTimeout(() => {
        const cmds = [
          `export TERM_ID="${id}"`,
          `alias cc='echo -ne "\\x1b]7777;cc-start;\\x07" && su -l claudeuser -c "claude --dangerously-skip-permissions" ; echo -ne "\\x1b]7777;cc-stop;\\x07"'`,
          `alias cctree='echo -ne "\\x1b]7777;cctree-request;$$\\x07" && sleep 999999'`,
          ...(workDir ? [`cd ${quotedWorkDir} 2>/dev/null`] : []),
          'clear'
        ]
        pty.write(cmds.join('\n') + '\n')
      }, 500)
    }

    const onDataDisposable = pty.onData((data) => {
      const filtered = containerId ? this.parseAndStripOsc(data, id) : data
      if (filtered) onData?.(filtered)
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
