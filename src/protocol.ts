// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

/**
 * One marker comment `<marker>: <ceiling>, <upgrade path>`: its 1-based line, the text before the
 * first comma and the text after it. `upgrade` is '' when nothing follows the comma or there is none (no-trigger).
 * `probableFalseHit`: no comma, or words of a keyboard shortcut note; the row still counts.
 */
export type LedgerRow = { line: number; ceiling: string; upgrade: string; probableFalseHit: boolean }

/** The rows of one file, the file relative to the workspace folder. */
export type LedgerFile = { file: string; rows: LedgerRow[] }

/**
 * A ledger as scanned at `scannedAt` (milliseconds since the epoch), when HEAD named `commit` (null
 * outside Git or before the first commit). `stale`: HEAD or a file changed since, or may have.
 * `cacheProblem`: why the ledger could not be read from or kept in the plugin's storage.
 */
export type Scan = { files: LedgerFile[]; commit: string | null; scannedAt: number; stale: boolean; cacheProblem?: string }

/** The focused workspace. `remote`: on another host, never read. */
export type WorkspaceLedger = { id: string; name: string; path: string } & (
  | ({ state: 'read' } & Scan)
  | { state: 'failed'; error: string }
  | { state: 'remote'; hostId: string }
)

/** `none`: no workspace is focused. `unlisted`: `workspace.list` has no row with the focused
 *  workspace's id (`name` is its display name, `truncated` that the list was cut short). */
export type Focus = { state: 'none' } | { state: 'unlisted'; name: string; truncated: boolean } | WorkspaceLedger

/** The level new Ponytail sessions start at, where it came from, and why the config file could not be used. */
export type Level = {
  level: 'off' | 'lite' | 'full' | 'ultra'
  source: 'environment' | 'config' | 'default'
  configPath: string
  problem?: string
}

/** `settingsProblems`: the search settings left out of the pattern and why; `fetchedAt`: milliseconds since the epoch. */
export type LedgerAnswer =
  | { ok: true; level: Level; settingsProblems: string[]; focus: Focus; fetchedAt: number }
  | { ok: false; error: string }

declare module 'orca' {
  interface PluginRequests {
    /** The debt ledger of the focused workspace, and the default Ponytail level. `scan`: scan the
     *  files changed since the cached ledger; else the cached ledger, scanned only when there is none. */
    'ponytail.ledger': { input: { scan?: boolean } | undefined; output: LedgerAnswer }
    /** Opens `path`, relative to the workspace folder, in Orca's editor at its top (`editor.open`). */
    'ponytail.open': { input: { workspaceId: string; path: string }; output: { opened: true } }
  }
}
