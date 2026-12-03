// `orca plugin check` renders the panel once per scenario; `requests` stands in for the worker's
// answer, so check never runs git or reads Ponytail's config.
import { defineCheck } from 'orca/testing'
import { LEDGER_FILES, NOW } from './ledger-fixtures'
import type { Focus, LedgerAnswer, Level } from './protocol'

const LEVEL: Level = { level: 'lite', source: 'config', configPath: '/home/dev/.config/ponytail/config.json' }

function ledger(focus: Focus, level = LEVEL, settingsProblems: string[] = []): LedgerAnswer {
  return { ok: true, level, settingsProblems, focus, fetchedAt: NOW }
}

export default defineCheck({
  ledger: { requests: { 'ponytail.ledger': () => ledger({ id: 'wt-app', name: 'app', path: '/work/app', state: 'read', files: LEDGER_FILES }) } },
  clean: { requests: { 'ponytail.ledger': () => ledger({ id: 'f-notes', name: 'notes', path: '/work/notes', state: 'read', files: [] }) } },
  none: { requests: { 'ponytail.ledger': () => ledger({ state: 'none' }, { level: 'full', source: 'default', configPath: LEVEL.configPath }) } },
  unlisted: { requests: { 'ponytail.ledger': () => ledger({ state: 'unlisted', name: 'gone', truncated: true }) } },
  remote: { requests: { 'ponytail.ledger': () => ledger({ id: 'wt-server', name: 'api', path: '/srv/api', state: 'remote', hostId: 'ssh:build-box' }) } },
  failed: {
    requests: {
      'ponytail.ledger': () =>
        ledger(
          { id: 'wt-hang', name: 'big-repo', path: '/work/big-repo', state: 'failed', error: 'stopped: the read took longer than its time limit' },
          { level: 'full', source: 'default', configPath: LEVEL.configPath, problem: `${LEVEL.configPath} is not valid JSON` },
          [
            'Extra comment prefixes not used: give up to 8, separated by spaces, each 1 to 8 ASCII characters.',
            'Custom marker word not used: give letters, digits, _ or -, at most 32.'
          ]
        )
    }
  },
  error: { requests: { 'ponytail.ledger': (): LedgerAnswer => ({ ok: false, error: 'Orca could not read the focused workspace' }) } }
})
