// Recorded output for the tests and check scenarios.
//
// LEDGER_OUTPUT is the stdout of the command in src/ledger-command.ts (git 2.54) in a Git folder
// holding src/cache.ts with a `//` marker comment, scripts/build.py with a `#` marker comment,
// docs/notes.md with the marker word in prose (no match) and an ignored dist/bundle.js with a
// marker comment (no match). WORKSPACES has the shape of Orca's `workspace.list` answer, with
// example ids and paths.
import type { HostResult } from 'orca/host'

export const LEDGER_OUTPUT =
  'scripts/build.py\u00005\u0000    # ponytail: copies files one by one, use a pool when builds get slow\n' +
  'src/cache.ts\u00003\u0000// shortcut: one process-wide map with no eviction, add an LRU when memory grows\n'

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
