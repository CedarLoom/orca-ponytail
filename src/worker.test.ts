// Runs the worker's activate(orca) over a mock host, with a recorded workspace list and recorded
// git grep output in place of git.
import type { HostResult } from 'orca/host'
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import type { JsonValue } from 'orca/worker'
import { createLedgerRunner, type ExecFile } from './ledger-command'
import { NOW, WORKSPACES } from './ledger-fixtures'
import type { Level } from './protocol'
import { createWorker } from './worker'

const LEVEL: Level = { level: 'lite', source: 'config', configPath: '/home/dev/.config/ponytail/config.json' }

type Setup = {
  focus: HostResult<'workspace.readContext'>
  list?: HostResult<'workspace.list'>
  settings?: Record<string, JsonValue>
  /** More host answers, such as a failing `settings.get`. */
  results?: Record<string, unknown>
  /** git's answer; `hang`: the read ends only when its signal aborts. */
  git?: { stdout: string } | 'hang'
}

function focusOn(workspaceId: string, displayName: string): HostResult<'workspace.readContext'> {
  return { workspaceId, branch: 'main', displayName, terminals: [] }
}

async function start(setup: Setup) {
  const ran: { cwd: string; pattern: string | undefined }[] = []
  const execFile: ExecFile = (_file, args, options, callback) => {
    ran.push({ cwd: options.cwd, pattern: args.at(-1) })
    if (setup.git === 'hang') {
      options.signal.addEventListener('abort', () =>
        callback(Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' }), '', '')
      )
    } else callback(null, setup.git?.stdout ?? '', '')
    return undefined
  }
  const worker = createWorker({ run: createLedgerRunner(execFile), readLevel: async () => LEVEL, now: () => NOW, limits: { workspaceMs: 50 } })
  const host = mockHost({
    results: { 'workspace.readContext': () => setup.focus, 'workspace.list': setup.list ?? WORKSPACES, ...setup.results },
    settings: setup.settings ?? {}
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
      files: [{ file: 'db/query.sql', rows: [{ line: 3, ceiling: 'rename the column', upgrade: 'when the API v2 ships', probableFalseHit: false }] }]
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
