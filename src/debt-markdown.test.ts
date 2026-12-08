// PONYTAIL-DEBT.md as written from a ledger: rows grouped by file, the count at the end, Markdown
// characters of comment text escaped, and the clean ledger.
import { assert, test } from 'orca/testing'
import { debtMarkdown } from './debt-markdown'
import { LEDGER_FILES } from './ledger-fixtures'

void test('writes one row per marker, grouped by file, with the count at the end', () => {
  assert.equal(
    debtMarkdown(LEDGER_FILES),
    [
      '# Shortcut debt',
      '',
      '## scripts/build.py',
      '',
      '- scripts/build.py:5, ceiling: copies files one by one, upgrade: use a pool when builds get slow',
      '- scripts/build.py:6, ceiling: no lock around the counter, no-trigger, probable false hit',
      '- scripts/build.py:7, ceiling: linear scan, upgrade: use a map when the list passes 1,000 items',
      '',
      '## src/cache.ts',
      '',
      '- src/cache.ts:3, ceiling: one process-wide map with no eviction, upgrade: add an LRU when memory grows',
      '- src/cache.ts:4, ceiling: retries are fixed at three, no-trigger',
      '- src/cache.ts:5, ceiling: Ctrl+S saves the draft, no-trigger, probable false hit',
      '- src/cache.ts:6, ceiling: Ctrl+S saves the draft, upgrade: Esc drops it, probable false hit',
      '',
      '7 markers, 3 with no trigger.',
      ''
    ].join('\n')
  )
})

void test('escapes Markdown and line breaks in paths and comment text, and writes the clean ledger', () => {
  const files = [{ file: 'docs/a_b\n===.md', rows: [{ line: 2, ceiling: '<img src=x> [link](u) `code`', upgrade: '#1 & *now*', probableFalseHit: false }] }]
  assert.equal(
    debtMarkdown(files),
    [
      '# Shortcut debt',
      '',
      '## docs/a\\_b ===.md',
      '',
      '- docs/a\\_b ===.md:2, ceiling: \\<img src=x\\> \\[link\\](u) \\`code\\`, upgrade: \\#1 \\& \\*now\\*',
      '',
      '1 marker, 0 with no trigger.',
      ''
    ].join('\n')
  )
  assert.equal(debtMarkdown([]), '# Shortcut debt\n\nNo shortcut debt. Clean ledger.\n')
})
