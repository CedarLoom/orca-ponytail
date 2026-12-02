// The level new Ponytail sessions start at, read the way Ponytail's getDefaultMode() in
// hooks/ponytail-config.js reads it: PONYTAIL_DEFAULT_MODE, then `defaultMode` in its config.json,
// then `full`. Only read, never written.
import { join } from 'node:path'
import type { Level } from './protocol'

export type LevelDeps = {
  env: Readonly<Record<string, string | undefined>>
  platform: string
  homedir: string
  /** Reads a UTF-8 file; rejects with code ENOENT when it does not exist. */
  readFile: (path: string) => Promise<string>
}

const LEVELS: readonly Level['level'][] = ['off', 'lite', 'full', 'ultra']

/** Ponytail accepts `review` only for a session, never as a default. */
function levelOf(value: unknown): Level['level'] | null {
  if (typeof value !== 'string') return null
  const wanted = value.trim().toLowerCase()
  return LEVELS.find((level) => level === wanted) ?? null
}

/** Ponytail picks one directory and does not fall back to another when the file is missing. */
export function configPathOf({ env, platform, homedir }: Omit<LevelDeps, 'readFile'>): string {
  const xdg = env['XDG_CONFIG_HOME']
  if (xdg) return join(xdg, 'ponytail', 'config.json')
  if (platform === 'win32') return join(env['APPDATA'] || join(homedir, 'AppData', 'Roaming'), 'ponytail', 'config.json')
  return join(homedir, '.config', 'ponytail', 'config.json')
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

/** The `defaultMode` of the config text, or why the text is not usable. */
function configLevel(text: string): { level: Level['level'] | null } | { problem: string } {
  let config: unknown
  try {
    config = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return { problem: 'not valid JSON' }
  }
  return { level: levelOf(typeof config === 'object' && config !== null && 'defaultMode' in config ? config.defaultMode : undefined) }
}

export async function readLevel(deps: LevelDeps): Promise<Level> {
  const configPath = configPathOf(deps)
  const fromEnv = levelOf(deps.env['PONYTAIL_DEFAULT_MODE'])
  if (fromEnv !== null) return { level: fromEnv, source: 'environment', configPath }
  const fallback: Level = { level: 'full', source: 'default', configPath }
  let text: string
  try {
    text = await deps.readFile(configPath)
  } catch (error) {
    return isMissing(error) ? fallback : { ...fallback, problem: `${configPath} could not be read: ${message(error)}` }
  }
  const read = configLevel(text)
  if ('problem' in read) return { ...fallback, problem: `${configPath} is ${read.problem}` }
  return read.level === null ? fallback : { level: read.level, source: 'config', configPath }
}
