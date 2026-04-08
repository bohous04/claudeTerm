import { execFile, spawn } from 'child_process'
import { promisify } from 'util'
import fs from 'fs/promises'
import path from 'path'
import os from 'os'

const execFileAsync = promisify(execFile)

const CLAUDE_USER = 'claudeuser'
const CLAUDE_HOME = `/home/${CLAUDE_USER}`
const CLAUDE_CONFIG_DIR = `${CLAUDE_HOME}/.claude`
const CLAUDE_JSON_PATH = `${CLAUDE_HOME}/.claude.json`
const SAFE_PLUGIN_ID = /^[a-zA-Z0-9@._\/-]+$/
// Static OSC sequence — no user input, safe for shell use
const CC_DONE_OSC = '\\x1b]7777;cc-done;\\x07'

function validatePluginId(id: string): string {
  if (!SAFE_PLUGIN_ID.test(id)) throw new Error(`Invalid plugin ID: ${id}`)
  return id
}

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

  // Helpers for reading/writing JSON inside containers using base64 to avoid shell escaping issues
  private async dockerExec(containerId: string, cmd: string[], timeout = 120000) {
    return execFileAsync('docker', ['exec', containerId, ...cmd], { timeout })
  }

  private async readContainerJson(containerId: string, filePath: string): Promise<Record<string, any>> {
    try {
      const { stdout } = await this.dockerExec(containerId, ['cat', filePath], 10000)
      return JSON.parse(stdout.trim())
    } catch {
      return {}
    }
  }

  private async writeContainerJson(containerId: string, filePath: string, data: any): Promise<void> {
    const b64 = Buffer.from(JSON.stringify(data)).toString('base64')
    await this.dockerExec(containerId, ['bash', '-c',
      `echo '${b64}' | base64 -d > ${filePath} && chown ${CLAUDE_USER}:${CLAUDE_USER} ${filePath}`
    ], 10000)
  }

  // Ensure Claude Code's Stop hook emits an OSC for instant task-done detection
  async ensureStopHook(containerId: string): Promise<void> {
    try {
      const settingsPath = `${CLAUDE_CONFIG_DIR}/settings.json`
      const settings = await this.readContainerJson(containerId, settingsPath)
      const oscHook = { hooks: [{ type: 'command', command: `printf '${CC_DONE_OSC}' > /proc/$PPID/fd/1 2>/dev/null || printf '${CC_DONE_OSC}'` }] }
      settings.hooks = settings.hooks || {}
      const existing = JSON.stringify(settings.hooks.Stop || [])
      if (!existing.includes('cc-done')) {
        settings.hooks.Stop = [...(settings.hooks.Stop || []), oscHook]
        await this.writeContainerJson(containerId, settingsPath, settings)
      }
    } catch { /* container might not be ready */ }
  }

  // Check if Docker is running
  async checkDocker(): Promise<DockerStatus> {
    try {
      const { stdout } = await execFileAsync('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 5000 })
      return { running: true, version: stdout.trim() }
    } catch {
      return { running: false, version: null }
    }
  }

  // Attempt to start Docker Desktop
  async startDocker(): Promise<void> {
    const platform = process.platform
    if (platform === 'darwin') {
      await execFileAsync('open', ['-a', 'Docker'])
    } else if (platform === 'win32') {
      await execFileAsync('cmd', ['/c', 'start', '', 'Docker Desktop'])
    } else {
      await execFileAsync('systemctl', ['--user', 'start', 'docker-desktop'])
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

    // Always include Node.js feature (needed for Claude Code) unless the image already has it
    const features: Record<string, any> = {}
    const nodeImages = ['javascript-node', 'typescript-node']
    const hasNode = nodeImages.some(n => image.includes(n))
    if (!hasNode) {
      features['ghcr.io/devcontainers/features/node:1'] = { version: '22' }
    }

    // Pre-install Claude Code so it's cached in the Docker layer
    const claudeInstall = 'npm install -g @anthropic-ai/claude-code'
    if (postCreateCommand) {
      postCreateCommand = `${claudeInstall} && ${postCreateCommand}`
    } else {
      postCreateCommand = claudeInstall
    }

    const config: DevcontainerConfig = {
      image,
      features,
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

      // Remove any existing stopped container with the same name to prevent conflicts
      const containerName = `claudeterm-${projectName}`
      try {
        await execFileAsync('docker', ['rm', '-f', containerName], { timeout: 10000 })
      } catch {
        // Container doesn't exist — that's fine
      }

      return await new Promise<string>((resolve, reject) => {
        const proc = spawn('node', [
          devcontainerBin, 'up',
          '--workspace-folder', projectPath,
          '--id-label', `claudeterm.project=${projectName}`,
          '--id-label', `claudeterm.projectPath=${projectPath}`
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

        proc.on('close', async (code) => {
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

          // Keep 'starting' state during setup so polling doesn't dismiss the prompt early
          this.statuses.set(projectPath, {
            state: 'starting', containerId, error: null, ports: []
          })

          // Install Claude Code and inject credentials before resolving
          const setupStart = Date.now()
          if (containerId) {
            try {
              await this.setupClaudeInContainer(containerId, onLog)
            } catch (err: any) {
              onLog?.(`[ClaudeTerm] Claude Code setup warning: ${err.message}\n`)
            }
          }
          const setupDuration = Math.round((Date.now() - setupStart) / 1000)
          onLog?.(`[ClaudeTerm] Setup complete in ${setupDuration}s\n`)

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

  private getContainerId(projectPath: string): string {
    const status = this.statuses.get(projectPath)
    if (!status?.containerId) throw new Error('Container not running')
    return status.containerId
  }

  async pushSyncItemToContainer(projectPath: string, syncSubdir: string, itemName: string): Promise<void> {
    const cId = this.getContainerId(projectPath)
    const src = path.join(os.homedir(), '.claudeterm', 'sync', syncSubdir, itemName)
    const baseName = itemName.replace(/\.(md|json)$/, '')

    if (syncSubdir === 'skills' && itemName.endsWith('.md')) {
      const skillDir = `${CLAUDE_CONFIG_DIR}/skills/${baseName}`
      await this.dockerExec(cId, ['mkdir', '-p', skillDir], 10000)
      await execFileAsync('docker', ['cp', src, `${cId}:${skillDir}/SKILL.md`], { timeout: 15000 })
    } else if (syncSubdir === 'mcp-configs' && itemName.endsWith('.json')) {
      const config = await this.readContainerJson(cId, CLAUDE_JSON_PATH)
      config.mcpServers = { ...(config.mcpServers || {}), [baseName]: JSON.parse(await fs.readFile(src, 'utf-8')) }
      await this.writeContainerJson(cId, CLAUDE_JSON_PATH, config)
    } else if (syncSubdir === 'hooks' && itemName.endsWith('.json')) {
      const settings = await this.readContainerJson(cId, `${CLAUDE_CONFIG_DIR}/settings.json`)
      settings.hooks = { ...(settings.hooks || {}), [baseName]: JSON.parse(await fs.readFile(src, 'utf-8')) }
      await this.writeContainerJson(cId, `${CLAUDE_CONFIG_DIR}/settings.json`, settings)
    } else if (syncSubdir === 'plugins' && itemName.endsWith('.json')) {
      // Install plugin via Claude CLI inside the container
      const raw = await fs.readFile(src, 'utf-8')
      const pluginMeta = JSON.parse(raw)
      const pluginId = validatePluginId(pluginMeta.pluginId || itemName.replace(/\.json$/, ''))
      await this.dockerExec(cId, [
        'su', '-c', `claude plugin install ${pluginId}`, CLAUDE_USER
      ], 120000)
    } else {
      await this.dockerExec(cId, ['mkdir', '-p', `${CLAUDE_CONFIG_DIR}/${syncSubdir}`], 10000)
      await execFileAsync('docker', ['cp', src, `${cId}:${CLAUDE_CONFIG_DIR}/${syncSubdir}/${itemName}`], { timeout: 15000 })
    }
    await this.dockerExec(cId, ['chown', '-R', `${CLAUDE_USER}:${CLAUDE_USER}`, `${CLAUDE_CONFIG_DIR}/${syncSubdir}`], 10000).catch(() => {})
  }

  async removeFromContainer(projectPath: string, subdir: string, itemName: string): Promise<void> {
    const cId = this.getContainerId(projectPath)
    const baseName = itemName.replace(/\.(md|json)$/, '')

    if (subdir === 'skills' && itemName.endsWith('.md')) {
      await this.dockerExec(cId, ['rm', '-rf', `${CLAUDE_CONFIG_DIR}/skills/${baseName}`], 10000)
    } else if (subdir === 'mcp-configs' && itemName.endsWith('.json')) {
      const config = await this.readContainerJson(cId, CLAUDE_JSON_PATH)
      if (config.mcpServers) {
        delete config.mcpServers[baseName]
        await this.writeContainerJson(cId, CLAUDE_JSON_PATH, config)
      }
    } else if (subdir === 'hooks' && itemName.endsWith('.json')) {
      const settings = await this.readContainerJson(cId, `${CLAUDE_CONFIG_DIR}/settings.json`)
      if (settings.hooks) {
        delete settings.hooks[baseName]
        await this.writeContainerJson(cId, `${CLAUDE_CONFIG_DIR}/settings.json`, settings)
      }
    } else if (subdir === 'plugins' && itemName.endsWith('.json')) {
      const pluginId = validatePluginId(baseName)
      try {
        await this.dockerExec(cId, [
          'su', '-c', `claude plugin uninstall ${pluginId}`, CLAUDE_USER
        ], 30000)
      } catch {
        // Plugin may not support uninstall or may already be removed
      }
    } else {
      await this.dockerExec(cId, ['rm', '-rf', `${CLAUDE_CONFIG_DIR}/${subdir}/${itemName}`], 10000)
    }
  }

  async listContainerItems(projectPath: string): Promise<{ name: string; type: 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin'; subdir: string }[]> {
    const status = this.statuses.get(projectPath)
    if (!status?.containerId) return []
    const cId = status.containerId

    const [skillsResult, configResult, settingsResult, agentsResult, pluginsResult] = await Promise.allSettled([
      this.dockerExec(cId, ['ls', `${CLAUDE_CONFIG_DIR}/skills`], 10000),
      this.readContainerJson(cId, CLAUDE_JSON_PATH),
      this.readContainerJson(cId, `${CLAUDE_CONFIG_DIR}/settings.json`),
      this.dockerExec(cId, ['ls', `${CLAUDE_CONFIG_DIR}/agents`], 10000),
      this.readContainerJson(cId, `${CLAUDE_CONFIG_DIR}/plugins/installed_plugins.json`),
    ])

    const items: { name: string; type: 'skill' | 'mcp' | 'agent' | 'hook' | 'plugin'; subdir: string }[] = []

    if (skillsResult.status === 'fulfilled') {
      for (const name of skillsResult.value.stdout.trim().split('\n').filter(Boolean)) {
        items.push({ name: `${name}.md`, type: 'skill', subdir: 'skills' })
      }
    }
    if (configResult.status === 'fulfilled') {
      for (const name of Object.keys(configResult.value.mcpServers || {})) {
        items.push({ name: `${name}.json`, type: 'mcp', subdir: 'mcp-configs' })
      }
    }
    if (settingsResult.status === 'fulfilled') {
      for (const name of Object.keys(settingsResult.value.hooks || {})) {
        items.push({ name: `${name}.json`, type: 'hook', subdir: 'hooks' })
      }
    }
    if (agentsResult.status === 'fulfilled') {
      for (const name of agentsResult.value.stdout.trim().split('\n').filter(Boolean)) {
        items.push({ name, type: 'agent', subdir: 'agents' })
      }
    }
    if (pluginsResult.status === 'fulfilled') {
      const installed = pluginsResult.value
      if (installed.plugins && typeof installed.plugins === 'object') {
        for (const pluginId of Object.keys(installed.plugins)) {
          items.push({ name: `${pluginId}.json`, type: 'plugin', subdir: 'plugins' })
        }
      }
    }

    return items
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

  private async setupClaudeInContainer(containerId: string, onLog?: (data: string) => void): Promise<void> {
    // 1. Create non-root user (--dangerously-skip-permissions refuses root)
    try {
      await this.dockerExec(containerId, ['id', CLAUDE_USER], 10000)
    } catch {
      onLog?.('[ClaudeTerm] Creating non-root user...\n')
      try {
        await this.dockerExec(containerId, ['bash', '-c',
          `useradd -m -s /bin/bash ${CLAUDE_USER} 2>/dev/null || adduser --disabled-password --gecos "" ${CLAUDE_USER} 2>/dev/null; true`
        ], 15000)
      } catch (err: any) {
        onLog?.(`[ClaudeTerm] Could not create user: ${err.message}\n`)
      }
    }

    // 2. Ensure Node.js is available, then install Claude Code
    try {
      await this.dockerExec(containerId,['which', 'claude'], 10000)
      onLog?.('[ClaudeTerm] Claude Code already installed\n')
    } catch {
      // Ensure Node.js is installed
      try {
        await this.dockerExec(containerId,['node', '--version'], 10000)
      } catch {
        onLog?.('[ClaudeTerm] Installing Node.js...\n')
        try {
          await this.dockerExec(containerId,['bash', '-c',
            'apt-get update -qq && apt-get install -y -qq nodejs npm > /dev/null 2>&1'
          ], 120000)
        } catch {
          // Try with curl + nodesource
          try {
            await this.dockerExec(containerId,['bash', '-c',
              'curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs > /dev/null 2>&1'
            ], 120000)
          } catch (err: any) {
            onLog?.(`[ClaudeTerm] Failed to install Node.js: ${err.message}\n`)
            return
          }
        }
      }

      onLog?.('[ClaudeTerm] Installing Claude Code...\n')
      try {
        await this.dockerExec(containerId,['npm', 'install', '-g', '@anthropic-ai/claude-code'])
        onLog?.('[ClaudeTerm] Claude Code installed\n')
      } catch {
        try {
          await this.dockerExec(containerId,['sudo', 'npm', 'install', '-g', '@anthropic-ai/claude-code'])
        } catch (err: any) {
          onLog?.(`[ClaudeTerm] Failed to install Claude Code: ${err.message}\n`)
          return
        }
      }
    }

    // 3. Read OAuth credentials from host and inject into container
    if (process.platform === 'darwin') {
      try {
        const { stdout } = await execFileAsync('security', [
          'find-generic-password', '-s', 'Claude Code-credentials', '-w'
        ])
        const creds = JSON.parse(stdout.trim())
        if (creds?.claudeAiOauth) {
          // SECURITY: Credentials are written to the container filesystem, not baked into the image.
          // If someone runs `docker commit` on this container, credentials would be captured.
          // This is acceptable for local dev containers that are never pushed to registries.
          const credsPath = `${CLAUDE_CONFIG_DIR}/.credentials.json`
          await this.dockerExec(containerId, ['mkdir', '-p', CLAUDE_CONFIG_DIR], 10000)
          await this.writeContainerJson(containerId, credsPath, creds)
          await this.dockerExec(containerId, ['chmod', '600', credsPath], 10000)
          onLog?.('[ClaudeTerm] Auth credentials injected\n')
        }

        // Inject account config with trust pre-accepted
        const hostClaudeJson = path.join(os.homedir(), '.claude.json')
        try {
          const raw = await fs.readFile(hostClaudeJson, 'utf-8')
          const hostConfig = JSON.parse(raw)
          const trustEntry = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true }
          await this.writeContainerJson(containerId, CLAUDE_JSON_PATH, {
            hasCompletedOnboarding: true,
            lastOnboardingVersion: hostConfig.lastOnboardingVersion || '2.1.88',
            oauthAccount: hostConfig.oauthAccount || {},
            projects: {
              [CLAUDE_HOME]: trustEntry,
              '/': trustEntry,
            },
          })
          onLog?.('[ClaudeTerm] Account config injected\n')
        } catch {
          // .claude.json might not exist
        }
      } catch {
        onLog?.('[ClaudeTerm] Could not read credentials from keychain\n')
      }
    }

    // 4. Copy items from sync repo into the container
    const syncDir = path.join(os.homedir(), '.claudeterm', 'sync')
    let totalCopied = 0

    // 4a. Skills: flat .md → <name>/SKILL.md directory format (parallelized)
    try {
      const skillsDir = path.join(syncDir, 'skills')
      const entries = (await fs.readdir(skillsDir, { withFileTypes: true }))
        .filter(e => !e.name.startsWith('.') && e.isFile() && e.name.endsWith('.md'))
      if (entries.length > 0) {
        const skillDirs = entries.map(e => `${CLAUDE_CONFIG_DIR}/skills/${e.name.replace(/\.md$/, '')}`)
        await this.dockerExec(containerId, ['bash', '-c', `mkdir -p ${skillDirs.join(' ')}`], 10000)
        await Promise.all(entries.map(item => {
          const skillDir = `${CLAUDE_CONFIG_DIR}/skills/${item.name.replace(/\.md$/, '')}`
          return execFileAsync('docker', ['cp', path.join(skillsDir, item.name), `${containerId}:${skillDir}/SKILL.md`], { timeout: 15000 })
        }))
        totalCopied += entries.length
      }
    } catch { /* dir might not exist */ }

    // 4b. MCP configs: merge into .claude.json
    try {
      const mcpDir = path.join(syncDir, 'mcp-configs')
      const entries = await fs.readdir(mcpDir, { withFileTypes: true })
      const mcpServers: Record<string, any> = {}
      for (const item of entries) {
        if (item.name.startsWith('.') || !item.isFile() || !item.name.endsWith('.json')) continue
        mcpServers[item.name.replace(/\.json$/, '')] = JSON.parse(await fs.readFile(path.join(mcpDir, item.name), 'utf-8'))
        totalCopied++
      }
      if (Object.keys(mcpServers).length > 0) {
        const existing = await this.readContainerJson(containerId, CLAUDE_JSON_PATH)
        existing.mcpServers = { ...(existing.mcpServers || {}), ...mcpServers }
        await this.writeContainerJson(containerId, CLAUDE_JSON_PATH, existing)
      }
    } catch { /* dir might not exist */ }

    // 4c. Hooks + settings.json (merged into one read/write)
    const settingsPath = `${CLAUDE_CONFIG_DIR}/settings.json`
    const settings = await this.readContainerJson(containerId, settingsPath)
    settings.skipDangerousModePermissionPrompt = true
    settings.effortLevel = 'high'
    try {
      const hooksDir = path.join(syncDir, 'hooks')
      const entries = await fs.readdir(hooksDir, { withFileTypes: true })
      for (const item of entries) {
        if (item.name.startsWith('.') || !item.isFile() || !item.name.endsWith('.json')) continue
        const hookName = item.name.replace(/\.json$/, '')
        settings.hooks = { ...(settings.hooks || {}), [hookName]: JSON.parse(await fs.readFile(path.join(hooksDir, item.name), 'utf-8')) }
        totalCopied++
      }
    } catch { /* dir might not exist */ }
    // Inject Stop hook that emits OSC so ClaudeTerm can detect task completion instantly
    const stopHook = { hooks: [{ type: 'command', command: `printf '${CC_DONE_OSC}' > /dev/tty 2>/dev/null`, async: true }] }
    const existingStop = JSON.stringify(settings.hooks?.Stop || [])
    if (!existingStop.includes('cc-done')) {
      settings.hooks = { ...(settings.hooks || {}), Stop: [...(settings.hooks?.Stop || []), stopHook] }
    }
    await this.writeContainerJson(containerId, settingsPath, settings)

    // 4d. Agents (parallelized)
    try {
      const agentsDir = path.join(syncDir, 'agents')
      const entries = (await fs.readdir(agentsDir, { withFileTypes: true }))
        .filter(e => !e.name.startsWith('.'))
      if (entries.length > 0) {
        await this.dockerExec(containerId, ['mkdir', '-p', `${CLAUDE_CONFIG_DIR}/agents`], 10000)
        await Promise.all(entries.map(item =>
          execFileAsync('docker', ['cp', path.join(agentsDir, item.name), `${containerId}:${CLAUDE_CONFIG_DIR}/agents/${item.name}`], { timeout: 15000 })
        ))
        totalCopied += entries.length
      }
    } catch { /* dir might not exist */ }

    // 4e. Plugins: install via Claude CLI
    try {
      const pluginsDir = path.join(syncDir, 'plugins')
      const entries = (await fs.readdir(pluginsDir, { withFileTypes: true }))
        .filter(e => !e.name.startsWith('.') && e.isFile() && e.name.endsWith('.json'))
      for (const item of entries) {
        try {
          const raw = await fs.readFile(path.join(pluginsDir, item.name), 'utf-8')
          const meta = JSON.parse(raw)
          const pluginId = validatePluginId(meta.pluginId || item.name.replace(/\.json$/, ''))
          onLog?.(`[ClaudeTerm] Installing plugin: ${pluginId}\n`)
          await this.dockerExec(containerId, [
            'su', '-c', `claude plugin install ${pluginId}`, CLAUDE_USER
          ], 120000)
          totalCopied++
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err)
          onLog?.(`[ClaudeTerm] Failed to install plugin ${item.name}: ${errMsg}\n`)
        }
      }
    } catch { /* dir might not exist */ }

    if (totalCopied > 0) onLog?.(`[ClaudeTerm] Copied ${totalCopied} items from sync repo\n`)

    // Fix ownership
    await this.dockerExec(containerId, ['chown', '-R', `${CLAUDE_USER}:${CLAUDE_USER}`, CLAUDE_CONFIG_DIR], 10000).catch(() => {})
  }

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

  // List all ClaudeTerm containers from Docker (running or stopped)
  async listAll(): Promise<{ projectLabel: string; projectPath: string; containerId: string; state: string }[]> {
    try {
      const { stdout } = await execFileAsync('docker', [
        'ps', '-a',
        '--filter', 'label=claudeterm.project',
        '--format', '{{.ID}}\t{{.State}}\t{{.Label "claudeterm.project"}}\t{{.Label "claudeterm.projectPath"}}'
      ], { timeout: 10000 })

      const results: { projectLabel: string; projectPath: string; containerId: string; state: string }[] = []
      for (const line of stdout.trim().split('\n').filter(Boolean)) {
        const [containerId, state, projectLabel, projectPath] = line.split('\t')
        if (!containerId || !projectLabel) continue
        results.push({ containerId, state, projectLabel, projectPath: projectPath || '' })

        // Sync into statuses map — update existing entries too (handles external restarts)
        if (projectPath) {
          const existing = this.statuses.get(projectPath)
          if (!existing || existing.state !== 'starting') {
            this.statuses.set(projectPath, {
              state: state === 'running' ? 'running' : 'stopped',
              containerId: state === 'running' ? containerId : null,
              error: null,
              ports: existing?.ports || []
            })
          }
        }
      }
      return results
    } catch {
      return []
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
