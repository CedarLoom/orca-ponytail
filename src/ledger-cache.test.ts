// Runs the worker's cache against a real temporary Git repository: the first read scans in full,
// the next open shows the cache and marks it stale after a change, and a refresh greps only the
// changed files (a new marker, a deleted file, a removed marker, a file dirty at the last scan),
// or the whole folder again after a rewritten history.
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import { createGit, type ExecFile } from './ledger-command'
import type { LedgerRow, Level } from './protocol'
import { createWorker } from './worker'

const LEVEL: Level = { level: 'full', source: 'default', configPath: '/home/dev/.config/ponytail/config.json' }
const NOW = Date.parse('2026-12-02T09:00:00Z')
// The setup's own commits ignore the machine's Git config (signing, hooks, templates).
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' }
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

/** `greps`: the files after `--` of each git grep, sorted, or null for a search of the whole folder. */
async function start(dir: string) {
  const greps: (string[] | null)[] = []
  const recording: ExecFile = (file, args, options, callback) => {
    if (args.includes('grep')) greps.push(args.includes('--') ? args.slice(args.indexOf('--') + 1).toSorted() : null)
    return execFile(file, args, options, callback)
  }
  const worker = createWorker({ git: createGit(recording), readLevel: async () => LEVEL, now: () => NOW, limits: { workspaceMs: 10_000, rescanFiles: 500 } })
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
