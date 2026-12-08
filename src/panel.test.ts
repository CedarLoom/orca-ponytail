// The panel's row press: it asks the worker to open the row's file, shows why when that fails,
// and drops that warning on the next load.
import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import { LEDGER_FILES, NOW } from './ledger-fixtures'
import * as panel from './panel'
import type { LedgerAnswer } from './protocol'

const ANSWER: LedgerAnswer = {
  ok: true,
  level: { level: 'full', source: 'default', configPath: '/home/dev/.config/ponytail/config.json' },
  settingsProblems: [],
  focus: { id: 'wt-app', name: 'app', path: '/work/app', state: 'read', files: LEDGER_FILES, commit: null, scannedAt: NOW, stale: false },
  fetchedAt: NOW
}

void test('opens the pressed row file, names a failed open, and clears it on Refresh', async () => {
  const opened: unknown[] = []
  const host = mockHost({
    requests: {
      'ponytail.ledger': ANSWER,
      'ponytail.open': (input) => {
        opened.push(input)
        throw hostError('not_found', 'no such file')
      }
    }
  })
  const view = await mount(panel, { host })
  await view.press({ label: 'src/cache.ts:4' })
  assert.deepEqual(opened, [{ workspaceId: 'wt-app', path: 'src/cache.ts' }])
  assert.equal(view.find({ label: 'File not opened' }) === null, false)
  await view.press({ label: 'Refresh' })
  assert.equal(view.find({ label: 'File not opened' }), null)
})

void test('drops the failure of an open that a Refresh superseded', async () => {
  let fail: (() => void) | undefined
  const host = mockHost({
    requests: {
      // The Refresh's load starts before the pending open fails.
      'ponytail.ledger': (input) => {
        if (input?.scan === true) fail?.()
        return ANSWER
      },
      'ponytail.open': () =>
        new Promise((_resolve, reject) => {
          fail = () => reject(hostError('not_found', 'no such file'))
        })
    }
  })
  const view = await mount(panel, { host })
  const pressed = view.press({ label: 'src/cache.ts:4' })
  await view.press({ label: 'Refresh' })
  await pressed
  assert.equal(view.find({ label: 'File not opened' }), null)
})
