// The plugin's worker: answers the panel's `ponytail.ledger` request with the `shortcut:` and
// `ponytail:` comments of every local workspace Orca lists and the default Ponytail level. It only
// reads: one git command (src/ledger-command.ts) and Ponytail's config file.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import type { HostResult } from 'orca/host'
import type { OrcaWorkerApi } from 'orca/worker'
import { createLedgerRunner, type RunLedger } from './ledger-command'
import { parseMarkers } from './ledger-output'
import { readLevel } from './ponytail-level'
import type { LedgerAnswer, Level, WorkspaceLedger } from './protocol'

/** `workspaceMs` caps one workspace's read, `totalMs` the whole answer. */
export type Limits = { workspaceMs: number; totalMs: number }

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

async function readRow(row: WorkspaceRow, run: RunLedger, signal: AbortSignal): Promise<WorkspaceLedger> {
  const { id, name, path } = row
  try {
    return { id, name, path, state: 'read', markers: parseMarkers(await run(path, signal)) }
  } catch (error) {
    return { id, name, path, state: 'failed', error: message(error) }
  }
}

/** A row on another host has a path on that machine: a local git would read the wrong folder or none. */
function nextRow(row: WorkspaceRow, deps: WorkerDeps, request: AbortSignal, deadline: number): Promise<WorkspaceLedger> {
  const { id, name, path, hostId } = row
  if (hostId !== null && hostId !== 'local') return Promise.resolve({ id, name, path, state: 'remote', hostId })
  const remaining = deadline - deps.now()
  if (remaining <= 0 || request.aborted) return Promise.resolve({ id, name, path, state: 'not-read' })
  // Not AbortSignal.timeout: its timer does not keep the process alive, so the limit could never fire.
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), Math.min(deps.limits.workspaceMs, remaining))
  return readRow(row, deps.run, AbortSignal.any([request, limit.signal])).finally(() => clearTimeout(timer))
}

/** One workspace after the other, so the git searches do not compete for the disk. */
function readInTurn(rows: readonly WorkspaceRow[], deps: WorkerDeps, request: AbortSignal): Promise<WorkspaceLedger[]> {
  const deadline = deps.now() + deps.limits.totalMs
  const first: Promise<WorkspaceLedger[]> = Promise.resolve([])
  return rows.reduce(async (previous, row) => {
    const done = await previous
    return [...done, await nextRow(row, deps, request, deadline)]
  }, first)
}

async function ledger(orca: OrcaWorkerApi, deps: WorkerDeps, request: AbortSignal): Promise<LedgerAnswer> {
  try {
    const level = await deps.readLevel()
    const { workspaces, truncated } = await orca.host.call('workspace.list', undefined)
    const read = await readInTurn(workspaces, deps, request)
    return { ok: true, level, workspaces: read, truncated, fetchedAt: deps.now() }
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
  limits: { workspaceMs: 15_000, totalMs: 100_000 }
})

export default worker.activate
