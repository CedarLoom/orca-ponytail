// The plugin's worker: answers the panel's `ponytail.ledger` request with the debt ledger of the
// focused workspace (its `shortcut:` and `ponytail:` comments, split into ceiling and upgrade) and
// the default Ponytail level. It only reads: one git command (src/ledger-command.ts), the plugin's
// settings and Ponytail's config file.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import type { HostResult } from 'orca/host'
import type { OrcaWorkerApi } from 'orca/worker'
import { createLedgerRunner, searchOf, type RunLedger, type Search } from './ledger-command'
import { parseLedger } from './ledger-output'
import { readLevel } from './ponytail-level'
import type { Focus, LedgerAnswer, Level, WorkspaceLedger } from './protocol'

/** `workspaceMs` caps the read of the focused workspace. */
export type Limits = { workspaceMs: number }

export type WorkerDeps = {
  run: RunLedger
  readLevel: () => Promise<Level>
  /** Milliseconds since the epoch. */
  now: () => number
  limits: Limits
}

type WorkspaceRow = HostResult<'workspace.list'>['workspaces'][number]

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A row on another host has a path on that machine: a local git would read the wrong folder or none. */
async function readRow(row: WorkspaceRow, pattern: string, deps: WorkerDeps, request: AbortSignal): Promise<WorkspaceLedger> {
  const { id, name, path, hostId } = row
  if (hostId !== null && hostId !== 'local') return { id, name, path, state: 'remote', hostId }
  // Not AbortSignal.timeout: its timer does not keep the process alive, so the limit could never fire.
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), deps.limits.workspaceMs)
  try {
    const stdout = await deps.run(path, pattern, AbortSignal.any([request, limit.signal]))
    return { id, name, path, state: 'read', files: parseLedger(stdout, pattern) }
  } catch (error) {
    return { id, name, path, state: 'failed', error: message(error) }
  } finally {
    clearTimeout(timer)
  }
}

/** The focused workspace is the `workspace.list` row whose id readContext names. */
async function focusOf(orca: OrcaWorkerApi, pattern: string, deps: WorkerDeps, request: AbortSignal): Promise<Focus> {
  const context = await orca.host.call('workspace.readContext', undefined)
  if (context === null) return { state: 'none' }
  const { workspaces, truncated } = await orca.host.call('workspace.list', undefined)
  const row = workspaces.find((candidate) => candidate.id === context.workspaceId)
  if (row === undefined) return { state: 'unlisted', name: context.displayName, truncated }
  return readRow(row, pattern, deps, request)
}

/** The search of the plugin's settings; settings Orca cannot read leave the default search and a problem. */
async function searchOfSettings(orca: OrcaWorkerApi): Promise<Search> {
  try {
    return searchOf(await orca.settings.get())
  } catch (error) {
    return { pattern: searchOf({}).pattern, problems: [`Search settings not read, the default search is used: ${message(error)}`] }
  }
}

async function ledger(orca: OrcaWorkerApi, deps: WorkerDeps, request: AbortSignal): Promise<LedgerAnswer> {
  try {
    const level = await deps.readLevel()
    const { pattern, problems } = await searchOfSettings(orca)
    const focus = await focusOf(orca, pattern, deps, request)
    return { ok: true, level, settingsProblems: problems, focus, fetchedAt: deps.now() }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

export function createWorker(deps: WorkerDeps) {
  return {
    activate: (orca: OrcaWorkerApi): void => {
      orca.panels.handle('ponytail.ledger', (_input, context) => ledger(orca, deps, context.signal))
    }
  }
}

const worker = createWorker({
  run: createLedgerRunner(execFile),
  readLevel: () =>
    readLevel({ env: process.env, platform: process.platform, homedir: homedir(), readFile: (path) => readFile(path, 'utf8') }),
  now: () => Date.now(),
  limits: { workspaceMs: 15_000 }
})

export default worker.activate
