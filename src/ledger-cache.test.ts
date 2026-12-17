// Runs the worker's cache against a real temporary Git repository: the first read scans in full,
// the next open shows the cache and marks it stale after a change, and a refresh greps only the
// changed files (a new marker, a deleted file, a removed marker, a file dirty at the last scan),
// or the whole folder again after a rewritten history, a changed .gitignore or too many changes; a
// file changed during the scan leaves it stale; and none of it writes to the repository or runs its hooks.
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import { merge } from './ledger-cache'
import { createGit, type ExecFile, type Git } from './ledger-command'
import type { LedgerRow, Level } from './protocol'
import { createWorker } from './worker'

const LEVEL: Level = { level: 'full', source: 'default', configPath: '/home/dev/.config/ponytail/config.json' }
const NOW = Date.parse('2026-12-02T09:00:00Z')
// The setup and the worker ignore the machine's Git config (signing, hooks, templates, excludes).
const ISOLATED = { GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' }
const ENV = { ...process.env, ...ISOLATED }
const folders: string[] = []

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function git(cwd: string, ...args: string[]): string {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false']
  return execFileSync('git', [...identity, ...args], { cwd, env: ENV, encoding: 'utf8' }).trim()
}

function row(line: number, word: string): LedgerRow {
  return { line, ceiling: word, upgrade: `upgrade ${word}`, probableFalseHit: false }
}

/** A repository with a marker in a.ts, b.py and c.ts and none in d.ts, committed. */
function repository(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ponytail-cache-'))
  folders.push(dir)
  git(dir, 'init', '-q')
  writeFileSync(join(dir, 'a.ts'), '// shortcut: one, upgrade one\n')
  writeFileSync(join(dir, 'b.py'), '# shortcut: two, upgrade two\n')
  writeFileSync(join(dir, 'c.ts'), '// shortcut: three, upgrade three\n')
  writeFileSync(join(dir, 'd.ts'), 'export const d = 1\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'markers')
  return dir
}

const ALL = [
  { file: 'a.ts', rows: [row(1, 'one')] },
  { file: 'b.py', rows: [row(1, 'two')] },
  { file: 'c.ts', rows: [row(1, 'three')] }
]

/** `greps`: the files after `--` of each git grep, sorted, or null for a search of the whole folder.
 *  `wrap` changes the worker's git commands. */
async function start(dir: string, wrap = (commands: Git) => commands) {
  const greps: (string[] | null)[] = []
  const recording: ExecFile = (file, args, options, callback) => {
    if (args.includes('grep')) greps.push(args.includes('--') ? args.slice(args.indexOf('--') + 1).toSorted() : null)
    return execFile(file, args, { ...options, env: { ...options.env, ...ISOLATED } }, callback)
  }
  const worker = createWorker({ git: wrap(createGit(recording)), readLevel: async () => LEVEL, now: () => NOW, limits: { workspaceMs: 10_000, rescanChars: 20_000 } })
  const host = mockHost({
    results: {
      'workspace.readContext': () => ({ workspaceId: 'wt-repo', branch: 'main', displayName: 'repo', terminals: [] }),
      'workspace.list': {
        workspaces: [{ id: 'wt-repo', kind: 'worktree', name: 'repo', project: 'repo', projectId: 'p-repo', path: dir, branch: 'main', hostId: 'local' }],
        truncated: false
      }
    }
  })
  const mounted = await mountWorker({ default: worker.activate }, { host })
  const read = async (scan: boolean) => {
    const answer = await mounted.request('ponytail.ledger', { scan })
    if (!answer.ok || answer.focus.state !== 'read') assert.fail(JSON.stringify(answer))
    const { files, commit, stale } = answer.focus
    return { files, commit, stale }
  }
  return { greps, read }
}

void test('scans in full on the first open, then shows the cache, stale once a dirty file changes again', async () => {
  const dir = repository()
  writeFileSync(join(dir, 'd.ts'), 'export const d = 2\n')
  const { greps, read } = await start(dir)
  const head = git(dir, 'rev-parse', 'HEAD')

  assert.deepEqual(await read(false), { files: ALL, commit: head, stale: false })
  assert.deepEqual(await read(false), { files: ALL, commit: head, stale: false })
  writeFileSync(join(dir, 'd.ts'), 'export const d = 20\n')
  assert.deepEqual(await read(false), { files: ALL, commit: head, stale: true })
  assert.deepEqual(greps, [null])
})

void test('rescans only the files changed since the cached commit, those untracked and those dirty at the last scan', async () => {
  const dir = repository()
  writeFileSync(join(dir, 'd.ts'), '// shortcut: four, upgrade four\n')
  const { greps, read } = await start(dir)
  await read(true)
  git(dir, 'checkout', '-q', '--', 'd.ts')
  writeFileSync(join(dir, 'a.ts'), '// shortcut: one, upgrade one\n// shortcut: five, upgrade five\n')
  writeFileSync(join(dir, 'c.ts'), 'export const c = 3\n')
  git(dir, 'commit', '-q', '-m', 'more', '--', 'a.ts', 'c.ts')
  unlinkSync(join(dir, 'b.py'))
  writeFileSync(join(dir, 'e.ts'), '// shortcut: six, upgrade six\n')

  assert.equal((await read(false)).stale, true)
  assert.deepEqual(await read(true), {
    files: [
      { file: 'a.ts', rows: [row(1, 'one'), row(2, 'five')] },
      { file: 'e.ts', rows: [row(1, 'six')] }
    ],
    commit: git(dir, 'rev-parse', 'HEAD'),
    stale: false
  })
  assert.deepEqual(greps, [null, ['a.ts', 'b.py', 'c.ts', 'd.ts', 'e.ts']])
})

void test('scans the whole folder again when the cached commit is no longer an ancestor of HEAD', async () => {
  const dir = repository()
  const { greps, read } = await start(dir)
  await read(true)
  writeFileSync(join(dir, 'b.py'), '# shortcut: seven, upgrade seven\n')
  git(dir, 'commit', '-q', '--amend', '-a', '-m', 'rewritten')

  assert.deepEqual(await read(true), {
    files: [
      { file: 'a.ts', rows: [row(1, 'one')] },
      { file: 'b.py', rows: [row(1, 'seven')] },
      { file: 'c.ts', rows: [row(1, 'three')] }
    ],
    commit: git(dir, 'rev-parse', 'HEAD'),
    stale: false
  })
  assert.deepEqual(greps, [null, null])
})

void test('reads a changed working tree without touching the Git index', async () => {
  const dir = repository()
  const { read } = await start(dir)
  await read(true)
  // A newer time with the same content: a porcelain git diff would refresh .git/index here.
  utimesSync(join(dir, 'a.ts'), new Date(), new Date(Date.now() + 5_000))
  utimesSync(join(dir, '.git', 'index'), new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'))
  await read(false)
  await read(true)
  assert.equal(statSync(join(dir, '.git', 'index')).mtimeMs, 1_767_225_600_000)
})

void test('reads the changes without running the fsmonitor hook the repository configures', async () => {
  const dir = repository()
  writeFileSync(join(dir, 'hook.sh'), '#!/bin/sh\ntouch hook-ran\nexit 1\n', { mode: 0o755 })
  git(dir, 'config', 'core.fsmonitor', join(dir, 'hook.sh'))
  const { read } = await start(dir)
  await read(true)
  await read(true)
  assert.equal(existsSync(join(dir, 'hook-ran')), false)
})

void test('scans the whole folder again when a .gitignore changed, so a file it no longer excludes counts', async () => {
  const dir = repository()
  writeFileSync(join(dir, '.gitignore'), 'b.py\n')
  git(dir, 'add', '.gitignore')
  git(dir, 'commit', '-q', '-m', 'ignore')
  const { greps, read } = await start(dir)
  assert.deepEqual((await read(true)).files, [ALL[0], ALL[2]])
  writeFileSync(join(dir, '.gitignore'), '')
  git(dir, 'commit', '-q', '-a', '-m', 'unignore')
  assert.deepEqual((await read(true)).files, ALL)
  assert.deepEqual(greps, [null, null])
})

void test('marks the ledger stale and rescans a file the scan read that is gone after it', async () => {
  const dir = repository()
  let first = true
  const { greps, read } = await start(dir, (commands) => ({
    ...commands,
    grep: async (...args) => {
      if (first) writeFileSync(join(dir, 'f.ts'), '// shortcut: eight, upgrade eight\n')
      const output = await commands.grep(...args)
      if (first) unlinkSync(join(dir, 'f.ts'))
      first = false
      return output
    }
  }))
  const scanned = await read(true)
  assert.deepEqual([scanned.files, scanned.stale], [[...ALL, { file: 'f.ts', rows: [row(1, 'eight')] }], true])
  assert.equal((await read(false)).stale, true)
  assert.deepEqual((await read(true)).files, ALL)
  assert.deepEqual(greps, [null, ['f.ts']])
})

void test('scans the whole folder and stays stale while the changed files are too many to list', async () => {
  const dir = repository()
  const { greps, read } = await start(dir, (commands) => ({ ...commands, changedSince: async () => null }))
  await read(true)
  assert.deepEqual(await read(false), { files: ALL, commit: git(dir, 'rev-parse', 'HEAD'), stale: true })
  await read(true)
  assert.deepEqual(greps, [null, null])
})

void test('drops the cached rows under a rescanned folder and sorts the files by bytes, as git does', () => {
  const cached = [
    { file: 'nested/a.ts', rows: [row(1, 'gone')] },
    { file: 'nested.ts', rows: [row(1, 'kept')] },
    { file: 'sub/b.ts', rows: [row(1, 'gone')] },
    { file: '\uFFFD.ts', rows: [row(1, 'kept')] }
  ]
  const found = [{ file: '\u{1F600}.ts', rows: [row(1, 'new')] }]
  // UTF-8 puts U+FFFD (EF BF BD) before U+1F600 (F0 9F 98 80); UTF-16 code units put it after.
  assert.deepEqual(merge(cached, ['nested/', 'sub', '\u{1F600}.ts'], found), [
    { file: 'nested.ts', rows: [row(1, 'kept')] },
    { file: '\uFFFD.ts', rows: [row(1, 'kept')] },
    { file: '\u{1F600}.ts', rows: [row(1, 'new')] }
  ])
})
