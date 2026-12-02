// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

/** One `shortcut:` or `ponytail:` comment: the file relative to the workspace, its 1-based line and the line's text. */
export type Marker = { file: string; line: number; text: string }

/** `not-read`: the time budget of the answer was used up before this workspace. `remote`: on another host, never read. */
export type WorkspaceLedger = { id: string; name: string; path: string } & (
  | { state: 'read'; markers: Marker[] }
  | { state: 'failed'; error: string }
  | { state: 'remote'; hostId: string }
  | { state: 'not-read' }
)

/** The level new Ponytail sessions start at, where it came from, and why the config file could not be used. */
export type Level = {
  level: 'off' | 'lite' | 'full' | 'ultra'
  source: 'environment' | 'config' | 'default'
  configPath: string
  problem?: string
}

/** `truncated`: Orca listed only part of the workspaces; `fetchedAt`: milliseconds since the epoch. */
export type LedgerAnswer =
  | { ok: true; level: Level; workspaces: WorkspaceLedger[]; truncated: boolean; fetchedAt: number }
  | { ok: false; error: string }

declare module 'orca' {
  interface PluginRequests {
    /** The debt ledger of every workspace Orca lists, and the default Ponytail level. */
    'ponytail.ledger': { output: LedgerAnswer }
  }
}
