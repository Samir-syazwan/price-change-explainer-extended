// One settings loader for everyone (SUBMISSION.md 3.3, rule 6).
// Order: environment variables (server / Docker / developers), then settings.json in the user's data folder
// (the Windows installer's first-run pop-up writes it). Setting names are the ones in .env.example.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const APP_NAME = 'PriceChangeExplainerExtended'

/** True when started by the Windows installer's launcher. */
export function isInstalled(): boolean {
  return process.env.PCE_INSTALLED === '1'
}

export function userDataDir(): string {
  const base = process.env.APPDATA || join(homedir(), '.config')
  return join(base, APP_NAME)
}

export function settingsFile(): string {
  return join(userDataDir(), 'settings.json')
}

export function readSettings(): Record<string, string> {
  try {
    const data = JSON.parse(readFileSync(settingsFile(), 'utf8'))
    return typeof data === 'object' && data ? data : {}
  }
  catch {
    return {}
  }
}

/** Merge values into settings.json. All or nothing: written to a temporary file first. */
export function saveSettings(values: Record<string, string | undefined>): void {
  const data = readSettings()
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined) data[k] = v
  }
  const file = settingsFile()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  renameSync(tmp, file)
}

const ALIASES: Record<string, string[]> = { LLM_API_KEY: ['OPENAI_API_KEY'] }

export function setting(name: string, fallback?: string): string | undefined {
  for (const n of [name, ...(ALIASES[name] ?? [])]) {
    const env = process.env[n]
    if (env) return env
  }
  if (isInstalled() || existsSync(settingsFile())) {
    const s = readSettings()
    for (const n of [name, ...(ALIASES[name] ?? [])]) {
      if (s[n]) return String(s[n])
    }
  }
  return fallback
}

export function numberSetting(name: string, fallback: number): number {
  const v = Number(setting(name))
  return Number.isFinite(v) && v > 0 ? v : fallback
}

export function databasePath(): string {
  const p = setting('DATABASE_PATH')
  if (p === ':memory:') return p
  if (p) return resolve(p)
  return isInstalled() ? join(userDataDir(), 'app.sqlite') : resolve('.data', 'app.sqlite')
}

export function logDir(): string {
  const p = setting('LOG_DIR')
  if (p) return resolve(p)
  return isInstalled() ? join(userDataDir(), 'logs') : resolve('logs')
}

/** The small fictional sample shipped next to the installed program (the launcher sets PCE_SAMPLE_DIR). */
export function sampleDir(): string | null {
  const dir = process.env.PCE_SAMPLE_DIR
  return dir && existsSync(join(dir, 'exports')) && existsSync(join(dir, 'company_files')) ? dir : null
}

/** Show a secret safely: only its last four characters. */
export function masked(secret: string | undefined): string {
  return secret ? `****${secret.slice(-4)}` : '(not set)'
}
