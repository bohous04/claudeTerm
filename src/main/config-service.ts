import fs from 'fs/promises'
import path from 'path'
import os from 'os'

export interface AppConfig {
  // Synced settings
  cleanupThresholdDays: number
  maxRepoSizeGB: number
  githubAccounts: string[]
  syncRepoUrl: string
  autoSyncEnabled: boolean
  autoSyncIntervalMinutes: number

  // Local settings
  defaultShell: string
  reposDirectory: string
  githubToken: string
  debugMode: boolean
  soundOnComplete: boolean

  // Updater
  updaterAutoCheckEnabled: boolean
  updaterChannel: 'stable'
}

export class ConfigService {
  private configPath: string
  private config: AppConfig | null = null

  constructor() {
    this.configPath = path.join(os.homedir(), '.claudeterm', 'config.json')
  }

  getDefaults(): AppConfig {
    const isWindows = os.platform() === 'win32'
    return {
      cleanupThresholdDays: 7,
      maxRepoSizeGB: 5,
      githubAccounts: [],
      syncRepoUrl: '',
      autoSyncEnabled: false,
      autoSyncIntervalMinutes: 30,
      defaultShell: isWindows ? 'powershell.exe' : (process.env.SHELL || '/bin/zsh'),
      reposDirectory: path.join(os.homedir(), 'ClaudeTerm', 'repos'),
      githubToken: '',
      debugMode: false,
      soundOnComplete: true,
      updaterAutoCheckEnabled: true,
      updaterChannel: 'stable'
    }
  }

  async load(): Promise<AppConfig> {
    if (this.config) return this.config

    const defaults = this.getDefaults()

    try {
      const raw = await fs.readFile(this.configPath, 'utf-8')
      const stored = JSON.parse(raw)
      this.config = { ...defaults, ...stored }
    } catch {
      // File doesn't exist or is invalid — use defaults
      this.config = defaults
    }

    return this.config
  }

  async save(config: AppConfig): Promise<void> {
    this.config = config
    const dir = path.dirname(this.configPath)
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(this.configPath, JSON.stringify(config, null, 2), 'utf-8')
  }

  async get<K extends keyof AppConfig>(key: K): Promise<AppConfig[K]> {
    const config = await this.load()
    return config[key]
  }

  async set<K extends keyof AppConfig>(key: K, value: AppConfig[K]): Promise<void> {
    const config = await this.load()
    config[key] = value
    await this.save(config)
  }
}
