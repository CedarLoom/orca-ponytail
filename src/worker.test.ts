// Runs the worker's activate(orca) over a mock host, with a recorded workspace list and recorded
// git grep output in place of git; every other git command answers as outside Git.
// src/ledger-cache.test.ts runs the cache against a real repository. The PONYTAIL-DEBT.md command
// writes to a real temporary folder.
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HostResult } from 'orca/host'
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import type { JsonValue } from 'orca/worker'
import { createGit, searchOf, type ExecFile } from './ledger-command'
import { LEDGER_FILES, NOW, WORKSPACES } from './ledger-fixtures'
import type { Level } from './protocol'
import { createWorker } from './worker'

const LEVEL: Level = { level: 'lite', source: 'config', configPath: '/home/dev/.config/ponytail/config.json' }

type Setup = {
  focus: HostResult<'workspace.readContext'>
  list?: HostResult<'workspace.list'>
  settings?: Record<string, JsonValue>
  /** More host answers, such as a failing `settings.get`. */
  results?: Record<string, unknown>
  storage?: Record<string, JsonValue>
  /** git's answer; `hang`: the read ends only when its signal aborts. */
  git?: { stdout: string } | 'hang'
}

function focusOn(workspaceId: string, displayName: string): HostResult<'workspace.readContext'> {
  return { workspaceId, branch: 'main', displayName, terminals: [] }
}

async function start(setup: Setup) {
  const ran: { cwd: string; pattern: string | undefined }[] = []
  const execFile: ExecFile = (_file, args, options, callback) => {
    if (!args.includes('grep')) {
      callback(Object.assign(new Error('Command failed'), { code: 128 }), '', 'fatal: not a git repository\n')
      return undefined
    }
    ran.push({ cwd: options.cwd, pattern: args.at(-1) })
    if (setup.git === 'hang') {
      options.signal.addEventListener('abort', () =>
        callback(Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' }), '', '')
      )
    } else callback(null, setup.git?.stdout ?? '', '')
    return undefined
  }
  const worker = createWorker({ git: createGit(execFile), readLevel: async () => LEVEL, now: () => NOW, limits: { workspaceMs: 50, rescanChars: 20_000 } })
  const host = mockHost({
    results: { 'workspace.readContext': () => setup.focus, 'workspace.list': setup.list ?? WORKSPACES, ...setup.results },
    settings: setup.settings ?? {},
    storage: setup.storage ?? {}
  })
  const mounted = await mountWorker({ default: worker.activate }, { host })
  return { mounted, ran, host }
}

void test('reads the focused local workspace once, with the pattern of the search settings', async () => {
  const { mounted, ran } = await start({
    focus: focusOn('wt-app', 'app'),
    settings: { commentPrefixes: '--', markerWord: 'TODO' },
    git: { stdout: 'db/query.sql\u00003\u0000-- TODO: rename the column, when the API v2 ships\n' }
  })
  assert.deepEqual(await mounted.request('ponytail.ledger'), {
    ok: true,
    level: LEVEL,
    settingsProblems: [],
    focus: {
      id: 'wt-app',
      name: 'app',
      path: '/work/app',
      state: 'read',
      files: [{ file: 'db/query.sql', rows: [{ line: 3, ceiling: 'rename the column', upgrade: 'when the API v2 ships', probableFalseHit: false }] }],
      commit: null,
      scannedAt: NOW,
      stale: false
    },
    fetchedAt: NOW
  })
  assert.deepEqual(ran, [{ cwd: '/work/app', pattern: '(#|//|/[*]|--) ?(shortcut|ponytail|TODO):' }])
  assert.deepEqual(mounted.refusals, [])
})

void test('answers no focus without listing workspaces or running git', async () => {
  const { mounted, ran, host } = await start({ focus: null })
  assert.deepEqual(await mounted.request('ponytail.ledger'), { ok: true, level: LEVEL, settingsProblems: [], focus: { state: 'none' }, fetchedAt: NOW })
  assert.deepEqual(host.callsOf('workspace.list'), [])
  assert.deepEqual(ran, [])
})

void test('leaves a focused workspace on another host unread', async () => {
  const { mounted, ran } = await start({ focus: focusOn('wt-server', 'api') })
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok ? answer.focus : answer, { id: 'wt-server', name: 'api', path: '/srv/api', state: 'remote', hostId: 'ssh:build-box' })
  assert.deepEqual(ran, [])
})

void test('names a focused workspace that Orca does not list, and that the list was cut short', async () => {
  const { mounted, ran } = await start({ focus: focusOn('wt-gone', 'gone'), list: { ...WORKSPACES, truncated: true } })
  assert.deepEqual(await mounted.request('ponytail.ledger'), {
    ok: true,
    level: LEVEL,
    settingsProblems: [],
    focus: { state: 'unlisted', name: 'gone', truncated: true },
    fetchedAt: NOW
  })
  assert.deepEqual(ran, [])
})

void test('searches with the default pattern and names the problems when both settings are invalid', async () => {
  const { mounted, ran } = await start({ focus: focusOn('f-notes', 'notes'), settings: { commentPrefixes: 'a b c d e f g h i', markerWord: 'TO DO' } })
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok ? answer.settingsProblems : answer, [
    'Extra comment prefixes not used: give up to 8, separated by spaces, each 1 to 8 ASCII characters.',
    'Custom marker word not used: give letters, digits, _ or -, at most 32.'
  ])
  assert.deepEqual(ran, [{ cwd: '/work/notes', pattern: '(#|//|/[*]) ?(shortcut|ponytail):' }])
})

void test('searches with the default pattern and names the problem when the settings cannot be read', async () => {
  const { mounted, ran } = await start({
    focus: focusOn('f-notes', 'notes'),
    results: {
      'settings.get': () => {
        throw hostError('unavailable', 'settings store is unavailable')
      }
    }
  })
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok ? answer.settingsProblems : answer, ['Search settings not read, the default search is used: settings store is unavailable'])
  assert.deepEqual(ran, [{ cwd: '/work/notes', pattern: '(#|//|/[*]) ?(shortcut|ponytail):' }])
})

void test('stops the read at its time limit', async () => {
  const { mounted } = await start({ focus: focusOn('wt-hang', 'big-repo'), git: 'hang' })
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok ? answer.focus : answer, {
    id: 'wt-hang',
    name: 'big-repo',
    path: '/work/big-repo',
    state: 'failed',
    error: 'stopped: the read took longer than its time limit'
  })
})

const CACHED = { version: 1, pattern: searchOf({}).pattern, commit: null, dirty: [], scannedAt: NOW - 60_000, files: LEDGER_FILES }

void test('shows the cached ledger on open without searching, and scans on Refresh', async () => {
  const { mounted, ran, host } = await start({ focus: focusOn('wt-app', 'app'), storage: { 'ledger:/work/app': CACHED } })
  const opened = await mounted.request('ponytail.ledger', { scan: false })
  assert.deepEqual(opened.ok ? opened.focus : opened, {
    id: 'wt-app',
    name: 'app',
    path: '/work/app',
    state: 'read',
    files: LEDGER_FILES,
    commit: null,
    scannedAt: NOW - 60_000,
    stale: false
  })
  assert.deepEqual(ran, [])
  const refreshed = await mounted.request('ponytail.ledger', { scan: true })
  assert.deepEqual(refreshed.ok && refreshed.focus.state === 'read' ? [refreshed.focus.files, refreshed.focus.scannedAt] : refreshed, [[], NOW])
  assert.deepEqual(ran, [{ cwd: '/work/app', pattern: '(#|//|/[*]) ?(shortcut|ponytail):' }])
  assert.deepEqual(host.data().storage['ledger:/work/app'], { ...CACHED, scannedAt: NOW, files: [] })
})

void test('scans in full on open when the cache is unreadable or from another search', async () => {
  const caches: JsonValue[] = [{ ...CACHED, files: 'garbage' }, { ...CACHED, commit: '--output=x' }, { ...CACHED, pattern: '(#) ?(shortcut):' }, { ...CACHED, dirty: [['../other/a.ts', 'x']] }, { ...CACHED, files: [{ file: '/etc/hosts', rows: [] }] }]
  const scans = await Promise.all(
    caches.map(async (cache) => {
      const { mounted, ran } = await start({ focus: focusOn('wt-app', 'app'), storage: { 'ledger:/work/app': cache } })
      const answer = await mounted.request('ponytail.ledger', { scan: false })
      return [answer.ok && answer.focus.state === 'read' ? answer.focus.scannedAt : answer, ran.length]
    })
  )
  assert.deepEqual(scans, [
    [NOW, 1],
    [NOW, 1],
    [NOW, 1],
    [NOW, 1],
    [NOW, 1]
  ])
})

// The mock answers a request once every host call has settled: this one settles late, not never.
const late = () => new Promise((resolve) => setTimeout(() => resolve(null), 500))

void test('stops the read at its time limit while the storage has not answered', async () => {
  const { mounted } = await start({ focus: focusOn('wt-app', 'app'), results: { 'storage.get': late } })
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok ? answer.focus : answer, {
    id: 'wt-app',
    name: 'app',
    path: '/work/app',
    state: 'failed',
    error: 'stopped: the read took longer than its time limit'
  })
})

void test('shows the scanned ledger and names the problem when the storage refuses it', async () => {
  const { mounted } = await start({
    focus: focusOn('wt-app', 'app'),
    results: {
      'storage.set': () => {
        throw hostError('too_large', 'value is too large')
      }
    }
  })
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok && answer.focus.state === 'read' ? [answer.focus.files, answer.focus.cacheProblem] : answer, [
    [],
    'The ledger was not cached: value is too large'
  ])
})

void test('leaves PONYTAIL-DEBT.md out of the ledger', async () => {
  const { mounted } = await start({
    focus: focusOn('wt-app', 'app'),
    git: { stdout: 'PONYTAIL-DEBT.md\u00005\u0000- a.ts:2, ceiling: note // shortcut: nested\na.ts\u00002\u0000// shortcut: note // shortcut: nested\n' }
  })
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok && answer.focus.state === 'read' ? answer.focus.files.map((entry) => entry.file) : answer, ['a.ts'])
})

void test('opens a row file through editor.open', async () => {
  const { mounted, host } = await start({ focus: focusOn('wt-app', 'app'), results: { 'editor.open': { opened: true } } })
  assert.deepEqual(await mounted.request('ponytail.open', { workspaceId: 'wt-app', path: 'src/cache.ts' }), { opened: true })
  assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'wt-app', path: 'src/cache.ts' }])
  assert.deepEqual(mounted.refusals, [])
})

void test('writes PONYTAIL-DEBT.md in place of a symlink, leaving its target untouched', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ponytail-debt-'))
  try {
    writeFileSync(join(dir, 'target.txt'), 'keep')
    symlinkSync(join(dir, 'target.txt'), join(dir, 'PONYTAIL-DEBT.md'))
    const list = { workspaces: [{ id: 'wt-app', kind: 'worktree' as const, name: 'app', path: dir, branch: 'main', hostId: 'local' }], truncated: false }
    const { mounted } = await start({ focus: focusOn('wt-app', 'app'), list, git: { stdout: 'a.ts\u00002\u0000// shortcut: no cache, add one past 1k calls\n' } })
    assert.equal(await mounted.command('ponytail.writeDebt'), 'Wrote PONYTAIL-DEBT.md to app: 1 marker, 0 with no trigger.')
    assert.equal(lstatSync(join(dir, 'PONYTAIL-DEBT.md')).isSymbolicLink(), false)
    assert.equal(
      readFileSync(join(dir, 'PONYTAIL-DEBT.md'), 'utf8'),
      '# Shortcut debt\n\n## a.ts\n\n- a.ts:2, ceiling: no cache, upgrade: add one past 1k calls\n\n1 marker, 0 with no trigger.\n'
    )
    assert.equal(readFileSync(join(dir, 'target.txt'), 'utf8'), 'keep')
    assert.deepEqual(readdirSync(dir).toSorted(), ['PONYTAIL-DEBT.md', 'target.txt'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

void test('names the search settings left out when it writes PONYTAIL-DEBT.md', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ponytail-debt-'))
  try {
    const list = { workspaces: [{ id: 'f-notes', kind: 'folder' as const, name: 'notes', path: dir, branch: null, hostId: null }], truncated: false }
    const { mounted } = await start({ focus: focusOn('f-notes', 'notes'), list, settings: { markerWord: 'TO DO' } })
    assert.equal(
      await mounted.command('ponytail.writeDebt'),
      'Wrote PONYTAIL-DEBT.md to notes: no shortcut debt. Custom marker word not used: give letters, digits, _ or -, at most 32.'
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

void test('writes nothing for a workspace on another host', async () => {
  const { mounted, ran } = await start({ focus: focusOn('wt-server', 'api') })
  assert.equal(await mounted.command('ponytail.writeDebt'), 'PONYTAIL-DEBT.md not written: workspace api is on another host.')
  assert.deepEqual(ran, [])
})
