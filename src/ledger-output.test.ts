// The comment grammar on recorded git grep output: ceiling and upgrade split at the first comma,
// no-trigger rows, the old `ponytail:` marker, probable false hits, and the custom marker word.
import { assert, test } from 'orca/testing'
import { CUSTOM_OUTPUT, LEDGER_OUTPUT } from './ledger-fixtures'
import { parseLedger } from './ledger-output'

void test('splits each marker into ceiling and upgrade, grouped by file, and marks probable false hits', () => {
  assert.deepEqual(parseLedger(LEDGER_OUTPUT, '(#|//|/[*]) ?(shortcut|ponytail):'), [
    {
      file: 'scripts/build.py',
      rows: [
        { line: 5, ceiling: 'copies files one by one', upgrade: 'use a pool when builds get slow', probableFalseHit: false },
        { line: 6, ceiling: 'no lock around the counter', upgrade: '', probableFalseHit: true },
        { line: 7, ceiling: 'linear scan', upgrade: 'use a map when the list passes 1,000 items', probableFalseHit: false }
      ]
    },
    {
      file: 'src/cache.ts',
      rows: [
        { line: 3, ceiling: 'one process-wide map with no eviction', upgrade: 'add an LRU when memory grows', probableFalseHit: false },
        { line: 4, ceiling: 'retries are fixed at three', upgrade: '', probableFalseHit: false },
        { line: 5, ceiling: 'Ctrl+S saves the draft', upgrade: '', probableFalseHit: true },
        { line: 6, ceiling: 'Ctrl+S saves the draft', upgrade: 'Esc drops it', probableFalseHit: true }
      ]
    }
  ])
})

void test('finds the marker with the pattern git searched, so a custom prefix and word split too', () => {
  const files = parseLedger(CUSTOM_OUTPUT, '(#|//|/[*]|--) ?(shortcut|ponytail|TODO):')
  assert.deepEqual(
    files.map((entry) => entry.file),
    ['db/query.sql', 'scripts/build.py', 'src/cache.ts']
  )
  assert.deepEqual(files[0], {
    file: 'db/query.sql',
    rows: [
      { line: 2, ceiling: 'full table scan', upgrade: 'add an index past 10k rows', probableFalseHit: false },
      { line: 3, ceiling: 'rename the column', upgrade: 'when the API v2 ships', probableFalseHit: false }
    ]
  })
})
