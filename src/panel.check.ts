// `orca plugin check` renders the panel once per scenario; `requests` stands in for the worker's
// answer, so check never runs git or reads Ponytail's config.
import { defineCheck } from 'orca/testing'
import { NOW } from './ledger-fixtures'
import type { LedgerAnswer, Level, WorkspaceLedger } from './protocol'

const LEVEL: Level = { level: 'lite', source: 'config', configPath: '/home/dev/.config/ponytail/config.json' }

const APP: WorkspaceLedger = {
  id: 'wt-app',
  name: 'app',
  path: '/work/app',
  state: 'read',
  markers: [
    { file: 'scripts/build.py', line: 5, text: '# ponytail: copies files one by one, use a pool when builds get slow' },
    { file: 'src/cache.ts', line: 3, text: '// shortcut: one process-wide map with no eviction, add an LRU when memory grows' }
  ]
}
const NOTES: WorkspaceLedger = { id: 'f-notes', name: 'notes', path: '/work/notes', state: 'read', markers: [] }
const REMOTE: WorkspaceLedger = { id: 'wt-server', name: 'api', path: '/srv/api', state: 'remote', hostId: 'ssh:build-box' }

function ledger(workspaces: WorkspaceLedger[], level = LEVEL): LedgerAnswer {
  return { ok: true, level, workspaces, truncated: false, fetchedAt: NOW }
}

export default defineCheck({
  ledger: { requests: { 'ponytail.ledger': () => ledger([APP, NOTES, REMOTE]) } },
  empty: { requests: { 'ponytail.ledger': () => ledger([], { level: 'full', source: 'default', configPath: LEVEL.configPath }) } },
  error: { requests: { 'ponytail.ledger': (): LedgerAnswer => ({ ok: false, error: 'Orca could not list the workspaces' }) } },
  remote: { requests: { 'ponytail.ledger': () => ledger([REMOTE]) } },
  partial: {
    requests: {
      'ponytail.ledger': () =>
        ledger(
          [
            APP,
            { id: 'wt-hang', name: 'big-repo', path: '/work/big-repo', state: 'failed', error: 'stopped: the read took longer than its time limit' },
            { id: 'f-notes', name: 'notes', path: '/work/notes', state: 'not-read' }
          ],
          { level: 'full', source: 'default', configPath: LEVEL.configPath, problem: `${LEVEL.configPath} is not valid JSON` }
        )
    }
  }
})
