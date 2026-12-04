// Recorded output for the tests and check scenarios.
//
// LEDGER_OUTPUT and CUSTOM_OUTPUT are the stdout of the command in src/ledger-command.ts (git 2.54.0),
// `git grep --no-index --exclude-standard --color=never -n -I -z -E -e <pattern>`, in a Git folder
// holding src/cache.ts with `//` and `/*` marker comments, scripts/build.py with `#` marker comments,
// db/query.sql with `--` comments, docs/notes.md with the marker word in prose (no match) and an
// ignored dist/bundle.js with a marker comment (no match). LEDGER_OUTPUT has the default pattern
// `(#|//|/[*]) ?(shortcut|ponytail):`; CUSTOM_OUTPUT the pattern of the settings `--` and `TODO`,
// `(#|//|/[*]|--) ?(shortcut|ponytail|TODO):`. WORKSPACES has the shape of Orca's `workspace.list`
// answer, with example ids and paths.
import type { HostResult } from 'orca/host'
import type { LedgerFile } from './protocol'

export const LEDGER_OUTPUT =
  'scripts/build.py\u00005\u0000    # ponytail: copies files one by one, use a pool when builds get slow\n' +
  'scripts/build.py\u00006\u0000#shortcut: no lock around the counter\n' +
  'scripts/build.py\u00007\u0000# shortcut: linear scan, use a map when the list passes 1,000 items\n' +
  'src/cache.ts\u00003\u0000// shortcut: one process-wide map with no eviction, add an LRU when memory grows\n' +
  'src/cache.ts\u00004\u0000/* shortcut: retries are fixed at three, */\n' +
  'src/cache.ts\u00005\u0000export const keys = 1 // shortcut: Ctrl+S saves the draft\n' +
  'src/cache.ts\u00006\u0000// shortcut: Ctrl+S saves the draft, Esc drops it\n'

export const CUSTOM_OUTPUT =
  'db/query.sql\u00002\u0000-- shortcut: full table scan, add an index past 10k rows\n' +
  'db/query.sql\u00003\u0000-- TODO: rename the column, when the API v2 ships\n' +
  LEDGER_OUTPUT

/** LEDGER_OUTPUT as the worker answers it. */
export const LEDGER_FILES: LedgerFile[] = [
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
]

/** The time the fixtures were read at: 2026-12-02T09:00:00Z. */
export const NOW = Date.parse('2026-12-02T09:00:00Z')

/** In order: A (local, with markers), H (local), B (local, no markers) and a workspace on an SSH host. */
export const WORKSPACES: HostResult<'workspace.list'> = {
  workspaces: [
    { id: 'wt-app', kind: 'worktree', name: 'app', project: 'app', projectId: 'p-app', path: '/work/app', branch: 'main', hostId: 'local' },
    { id: 'wt-hang', kind: 'worktree', name: 'big-repo', project: 'big-repo', projectId: 'p-big', path: '/work/big-repo', branch: 'main', hostId: 'local' },
    { id: 'f-notes', kind: 'folder', name: 'notes', project: null, projectId: null, path: '/work/notes', branch: null, hostId: null },
    { id: 'wt-server', kind: 'worktree', name: 'api', project: 'api', projectId: 'p-api', path: '/srv/api', branch: 'main', hostId: 'ssh:build-box' }
  ],
  truncated: false
}
