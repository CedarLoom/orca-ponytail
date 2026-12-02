// The default level, read in Ponytail's own order: environment, config.json, `full`.
import { assert, test } from 'orca/testing'
import { readLevel, type LevelDeps } from './ponytail-level'

const CONFIG = '/home/dev/.config/ponytail/config.json'

/** A file system holding only `files`; a missing file rejects with ENOENT, as node:fs does. */
function deps(env: Record<string, string>, files: Record<string, string | Error>, platform = 'linux'): LevelDeps {
  return {
    env,
    platform,
    homedir: '/home/dev',
    readFile: async (path) => {
      const file = files[path]
      if (file === undefined) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), { code: 'ENOENT' })
      if (file instanceof Error) throw file
      return file
    }
  }
}

void test('takes PONYTAIL_DEFAULT_MODE first, normalized, over the config', async () => {
  assert.deepEqual(await readLevel(deps({ PONYTAIL_DEFAULT_MODE: ' ULTRA' }, { [CONFIG]: '{"defaultMode": "lite"}' })), {
    level: 'ultra',
    source: 'environment',
    configPath: CONFIG
  })
})

void test('ignores review in the environment and reads the config, with a BOM', async () => {
  assert.deepEqual(await readLevel(deps({ PONYTAIL_DEFAULT_MODE: 'review' }, { [CONFIG]: '\uFEFF{"defaultMode": "lite"}' })), {
    level: 'lite',
    source: 'config',
    configPath: CONFIG
  })
})

void test('falls back to full for review in the config and for a missing file, without a problem', async () => {
  const expected = { level: 'full', source: 'default', configPath: CONFIG }
  assert.deepEqual(await readLevel(deps({}, { [CONFIG]: '{"defaultMode": "review"}' })), expected)
  assert.deepEqual(await readLevel(deps({}, {})), expected)
})

void test('falls back to full and names the problem when the config is not valid JSON or cannot be read', async () => {
  const unreadable = Object.assign(new Error(`EACCES: permission denied, open '${CONFIG}'`), { code: 'EACCES' })
  assert.deepEqual(await readLevel(deps({}, { [CONFIG]: '{"defaultMode": lite}' })), {
    level: 'full',
    source: 'default',
    configPath: CONFIG,
    problem: `${CONFIG} is not valid JSON`
  })
  assert.deepEqual(await readLevel(deps({}, { [CONFIG]: unreadable })), {
    level: 'full',
    source: 'default',
    configPath: CONFIG,
    problem: `${CONFIG} could not be read: EACCES: permission denied, open '${CONFIG}'`
  })
})

void test('reads only the config dir Ponytail picks: XDG_CONFIG_HOME, else APPDATA on Windows, else ~/.config', async () => {
  const xdg = '/xdg/ponytail/config.json'
  assert.deepEqual(await readLevel(deps({ XDG_CONFIG_HOME: '/xdg' }, { [xdg]: '{"defaultMode": "off"}', [CONFIG]: '{"defaultMode": "lite"}' })), {
    level: 'off',
    source: 'config',
    configPath: xdg
  })
  const roaming = '/home/dev/AppData/Roaming/ponytail/config.json'
  assert.deepEqual(await readLevel(deps({}, { [roaming]: '{"defaultMode": "lite"}' }, 'win32')), {
    level: 'lite',
    source: 'config',
    configPath: roaming
  })
})
