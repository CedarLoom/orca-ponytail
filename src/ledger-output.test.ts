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

void test('marks a key combination as a probable false hit, but not debt that names cmd-line, keyboard or keystroke', () => {
  const stdout =
    'cli.ts\u00001\u0000// shortcut: parses the cmd-line flags by hand, use a parser past 5 flags\n' +
    'cli.ts\u00002\u0000// shortcut: no keyboard trap in the dialog, add one before the audit\n' +
    'cli.ts\u00003\u0000// shortcut: saves on every keystroke, debounce when saves get slow\n' +
    'cli.ts\u00004\u0000// shortcut: Cmd-K opens the palette, Esc closes it\n'

  const [file] = parseLedger(stdout, '(#|//|/[*]) ?(shortcut|ponytail):')

  assert.deepEqual(
    file?.rows.map((row) => row.probableFalseHit),
    [false, false, false, true]
  )
})

void test('cuts the text at the first comment end after the marker word', () => {
  const stdout = 'a.c\u00009\u0000/* shortcut: no retry, add one past 3 failures */ call(); /* done */\n'

  const files = parseLedger(stdout, '(#|//|/[*]) ?(shortcut|ponytail):')

  assert.deepEqual(files, [{ file: 'a.c', rows: [{ line: 9, ceiling: 'no retry', upgrade: 'add one past 3 failures', probableFalseHit: false }] }])
})

void test('keeps a */ inside a line comment, such as a glob', () => {
  const stdout =
    'a.ts\u00001\u0000// shortcut: walks src/**/*.ts by hand, use a glob library past 1k files\n' +
    'a.py\u00002\u0000# shortcut: lists **/*.py with os.walk, use pathlib when it gets slow\n'

  const files = parseLedger(stdout, '(#|//|/[*]) ?(shortcut|ponytail):')

  assert.deepEqual(files, [
    { file: 'a.ts', rows: [{ line: 1, ceiling: 'walks src/**/*.ts by hand', upgrade: 'use a glob library past 1k files', probableFalseHit: false }] },
    { file: 'a.py', rows: [{ line: 2, ceiling: 'lists **/*.py with os.walk', upgrade: 'use pathlib when it gets slow', probableFalseHit: false }] }
  ])
})
