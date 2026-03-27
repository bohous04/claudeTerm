import { execFile, spawn } from 'child_process'
import { promisify } from 'util'
import fs from 'fs/promises'
import path from 'path'

const execFileAsync = promisify(execFile)

export interface DockerStatus {
  running: boolean
  version: string | null
}

export interface ContainerStatus {
  state: 'stopped' | 'starting' | 'running' | 'error'
  containerId: string | null
  error: string | null
  ports: { container: number; host: number }[]
}

export interface DevcontainerConfig {
  image: string
  features: Record<string, boolean>
  forwardPorts: number[]
  postCreateCommand: string
  remoteEnv: Record<string, string>
  customizations?: {
    vscode?: {
      extensions?: string[]
    }
  }
}

export class ContainerManager {
  private statuses: Map<string, ContainerStatus> = new Map()

  // Check if Docker is running
  async checkDocker(): Promise<DockerStatus> {
    try {
      const { stdout } = await execFileAsync('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 5000 })
      return { running: true, version: stdout.trim() }
    } catch {
      return { running: false, version: null }
    }
  }

  // Check if a project has a devcontainer.json
  async hasDevcontainer(projectPath: string): Promise<boolean> {
    try {
      await fs.access(path.join(projectPath, '.devcontainer', 'devcontainer.json'))
      return true
    } catch {
      return false
    }
  }

  // Read devcontainer.json
  async readConfig(projectPath: string): Promise<DevcontainerConfig | null> {
    try {
      const configPath = path.join(projectPath, '.devcontainer', 'devcontainer.json')
      const raw = await fs.readFile(configPath, 'utf-8')
      // Strip JSON comments (// and /* */) before parsing
      const stripped = raw.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
      return JSON.parse(stripped)
    } catch {
      return null
    }
  }

  // Write/update devcontainer.json
  async writeConfig(projectPath: string, config: DevcontainerConfig): Promise<void> {
    const dir = path.join(projectPath, '.devcontainer')
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(
      path.join(dir, 'devcontainer.json'),
      JSON.stringify(config, null, 2) + '\n'
    )
  }

  // Auto-generate devcontainer.json based on language detection
  async autoGenerate(projectPath: string): Promise<DevcontainerConfig> {
    const files = await fs.readdir(projectPath)
    let image = 'mcr.microsoft.com/devcontainers/base:ubuntu'
    let postCreateCommand = ''
    const forwardPorts: number[] = []

    if (files.includes('package.json')) {
      image = 'mcr.microsoft.com/devcontainers/javascript-node:22'
      postCreateCommand = 'npm install'
      forwardPorts.push(3000)
    } else if (files.includes('requirements.txt') || files.includes('pyproject.toml')) {
      image = 'mcr.microsoft.com/devcontainers/python:3.12'
      postCreateCommand = files.includes('requirements.txt') ? 'pip install -r requirements.txt' : 'pip install -e .'
      forwardPorts.push(8000)
    } else if (files.includes('go.mod')) {
      image = 'mcr.microsoft.com/devcontainers/go:1.22'
      forwardPorts.push(8080)
    } else if (files.includes('Cargo.toml')) {
      image = 'mcr.microsoft.com/devcontainers/rust:latest'
    } else if (files.includes('Gemfile')) {
      image = 'mcr.microsoft.com/devcontainers/ruby:latest'
      postCreateCommand = 'bundle install'
      forwardPorts.push(3000)
    }

    const config: DevcontainerConfig = {
      image,
      features: {},
      forwardPorts,
      postCreateCommand,
      remoteEnv: {}
    }

    await this.writeConfig(projectPath, config)
    return config
  }

  // Start a dev container using the devcontainers CLI
  async start(projectPath: string, onLog?: (data: string) => void): Promise<string> {
    this.statuses.set(projectPath, { state: 'starting', containerId: null, error: null, ports: [] })

    try {
      const devcontainerBin = path.join(
        path.dirname(require.resolve('@devcontainers/cli/package.json')),
        'dist', 'spec-node', 'devContainersSpecCLI.js'
      )

      const projectName = path.basename(projectPath).toLowerCase().replace(/[^a-z0-9-]/g, '-')

      // Inject container name into devcontainer.json if not already set
      await this.ensureContainerName(projectPath, projectName)

      return await new Promise<string>((resolve, reject) => {
        const proc = spawn('node', [
          devcontainerBin, 'up',
          '--workspace-folder', projectPath,
          '--id-label', `claudeterm.project=${projectName}`
        ], { timeout: 300000 })

        let stdout = ''
        let stderr = ''

        proc.stdout.on('data', (data: Buffer) => {
          const text = data.toString()
          stdout += text
          onLog?.(text)
        })

        proc.stderr.on('data', (data: Buffer) => {
          const text = data.toString()
          stderr += text
          onLog?.(text)
        })

        proc.on('close', (code) => {
          if (code !== 0) {
            const errMsg = stderr.trim().split('\n').pop() || `Process exited with code ${code}`
            this.statuses.set(projectPath, {
              state: 'error', containerId: null, error: errMsg, ports: []
            })
            reject(new Error(errMsg))
            return
          }

          let containerId: string | null = null
          try {
            const output = JSON.parse(stdout)
            containerId = output.containerId || null
          } catch {
            const match = stdout.match(/"containerId"\s*:\s*"([^"]+)"/)
            containerId = match ? match[1] : null
          }

          this.statuses.set(projectPath, {
            state: 'running', containerId, error: null, ports: []
          })
          resolve(containerId || '')
        })

        proc.on('error', (err) => {
          this.statuses.set(projectPath, {
            state: 'error', containerId: null, error: err.message, ports: []
          })
          reject(err)
        })
      })
    } catch (err: any) {
      if (this.statuses.get(projectPath)?.state !== 'error') {
        this.statuses.set(projectPath, {
          state: 'error', containerId: null, error: err.message || 'Failed to start container', ports: []
        })
      }
      throw err
    }
  }

  // Stop a container
  async stop(projectPath: string): Promise<void> {
    const status = this.statuses.get(projectPath)
    if (!status?.containerId) return

    try {
      await execFileAsync('docker', ['stop', status.containerId])
      this.statuses.set(projectPath, { state: 'stopped', containerId: null, error: null, ports: [] })
    } catch {
      // Container may already be stopped
      this.statuses.set(projectPath, { state: 'stopped', containerId: null, error: null, ports: [] })
    }
  }

  // Execute a command inside a running container
  async exec(projectPath: string, command: string[]): Promise<string> {
    const status = this.statuses.get(projectPath)
    if (!status?.containerId) throw new Error('Container not running')

    const result = await execFileAsync('docker', [
      'exec', status.containerId, ...command
    ])
    return result.stdout
  }

  // Get container status
  getStatus(projectPath: string): ContainerStatus {
    return this.statuses.get(projectPath) || {
      state: 'stopped', containerId: null, error: null, ports: []
    }
  }

  // Rebuild container
  async rebuild(projectPath: string, onLog?: (data: string) => void): Promise<string> {
    await this.stop(projectPath)
    return this.start(projectPath, onLog)
  }

  // Remove container and image
  async remove(projectPath: string): Promise<void> {
    const status = this.statuses.get(projectPath)
    if (status?.containerId) {
      try {
        await execFileAsync('docker', ['rm', '-f', status.containerId])
      } catch { /* ignore */ }
    }
    this.statuses.delete(projectPath)
  }

  // Inject --name into devcontainer.json runArgs
  private async ensureContainerName(projectPath: string, projectName: string): Promise<void> {
    try {
      const configPath = path.join(projectPath, '.devcontainer', 'devcontainer.json')
      const raw = await fs.readFile(configPath, 'utf-8')
      const stripped = raw.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
      const config = JSON.parse(stripped)

      const containerName = `claudeterm-${projectName}`
      const runArgs: string[] = config.runArgs || []

      // Check if --name is already set
      if (runArgs.includes('--name')) return

      runArgs.push('--name', containerName)
      config.runArgs = runArgs

      await fs.writeFile(configPath, JSON.stringify(config, null, 2) + '\n')
    } catch {
      // Config might not exist yet or be malformed — skip
    }
  }

  // Stop all running containers (called on app quit)
  async stopAll(): Promise<void> {
    const stops: Promise<void>[] = []
    for (const [projectPath, status] of this.statuses) {
      if (status.state === 'running' && status.containerId) {
        stops.push(this.stop(projectPath))
      }
    }
    await Promise.allSettled(stops)
  }
}
