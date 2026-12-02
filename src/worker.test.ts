// Runs the worker's activate(orca) over a mock host, with a recorded workspace list and recorded
// git grep output in place of git.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { createLedgerRunner, type ExecFile } from './ledger-command'
import { LEDGER_OUTPUT, NOW, WORKSPACES } from './ledger-fixtures'
import type { Level } from './protocol'
import { createWorker, type Limits } from './worker'

const LEVEL: Level = { level: 'lite', source: 'config', configPath: '/home/dev/.config/ponytail/config.json' }

type Answer = { stdout: string } | 'no-match' | 'hang'

/** git answers each folder from `answers`; a `hang` read ends only when its signal aborts, then moves the clock past the budget. */
async function start(answers: Record<string, Answer>, limits: Limits) {
  let clock = NOW
  const ran: string[] = []
  const execFile: ExecFile = (_file, _args, options, callback) => {
    ran.push(options.cwd)
    const answer = answers[options.cwd]
    if (answer === 'hang') {
      options.signal.addEventListener('abort', () => {
        clock = NOW + 150
        callback(Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' }), '', '')
      })
    } else if (answer === 'no-match') callback(Object.assign(new Error('Command failed: git grep'), { code: 1 }), '', '')
    else callback(null, answer?.stdout ?? '', '')
    return undefined
  }
  const worker = createWorker({ run: createLedgerRunner(execFile), readLevel: async () => LEVEL, now: () => clock, limits })
  const host = mockHost({ results: { 'workspace.list': WORKSPACES } })
  const mounted = await mountWorker({ default: worker.activate }, { host })
  return { mounted, ran }
}

void test('lists the markers of every local workspace with file and line, and lists a remote one unread', async () => {
  const { mounted, ran } = await start(
    { '/work/app': { stdout: LEDGER_OUTPUT }, '/work/big-repo': 'no-match', '/work/notes': 'no-match' },
    { workspaceMs: 15_000, totalMs: 100_000 }
  )
  assert.deepEqual(await mounted.request('ponytail.ledger'), {
    ok: true,
    level: LEVEL,
    workspaces: [
      {
        id: 'wt-app',
        name: 'app',
        path: '/work/app',
        state: 'read',
        markers: [
          { file: 'scripts/build.py', line: 5, text: '# ponytail: copies files one by one, use a pool when builds get slow' },
          { file: 'src/cache.ts', line: 3, text: '// shortcut: one process-wide map with no eviction, add an LRU when memory grows' }
        ]
      },
      { id: 'wt-hang', name: 'big-repo', path: '/work/big-repo', state: 'read', markers: [] },
      { id: 'f-notes', name: 'notes', path: '/work/notes', state: 'read', markers: [] },
      { id: 'wt-server', name: 'api', path: '/srv/api', state: 'remote', hostId: 'ssh:build-box' }
    ],
    truncated: false,
    fetchedAt: NOW
  })
  assert.deepEqual(ran, ['/work/app', '/work/big-repo', '/work/notes'])
  assert.deepEqual(mounted.refusals, [])
})

void test('stops a workspace at its time limit and leaves the rest past the total budget unread', async () => {
  const { mounted, ran } = await start(
    { '/work/app': { stdout: LEDGER_OUTPUT }, '/work/big-repo': 'hang', '/work/notes': 'no-match' },
    { workspaceMs: 50, totalMs: 100 }
  )
  const answer = await mounted.request('ponytail.ledger')
  assert.deepEqual(answer.ok ? answer.workspaces.map((row) => ({ id: row.id, state: row.state, error: 'error' in row ? row.error : null })) : answer, [
    { id: 'wt-app', state: 'read', error: null },
    { id: 'wt-hang', state: 'failed', error: 'stopped: the read took longer than its time limit' },
    { id: 'f-notes', state: 'not-read', error: null },
    { id: 'wt-server', state: 'remote', error: null }
  ])
  assert.deepEqual(ran, ['/work/app', '/work/big-repo'])
})
