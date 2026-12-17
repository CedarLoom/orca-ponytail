// The plugin's worker: answers the panel's `ponytail.ledger` request with the debt ledger of the
// focused workspace (its `shortcut:` and `ponytail:` comments, split into ceiling and upgrade) and
// the default Ponytail level. It keeps the last ledger per workspace folder in the plugin's storage
// and, on a refresh, rescans only the files changed since. In the workspace it reads the git
// commands of src/ledger-command.ts, file sizes and times; besides, the plugin's settings and
// Ponytail's config file. It opens a row's file in Orca's editor on `ponytail.open`, and its one
// workspace write is PONYTAIL-DEBT.md, on the command `ponytail.writeDebt`.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { HostResult } from 'orca/host'
import type { OrcaWorkerApi } from 'orca/worker'
import { debtMarkdown, countOf } from './debt-markdown'
import { cacheKey, cacheOf, isStale, merge, stampsOf, type Dirty, type LedgerCache } from './ledger-cache'
import { createGit, searchOf, type Git, type Search } from './ledger-command'
import { parseLedger } from './ledger-output'
import { readLevel } from './ponytail-level'
import type { Focus, LedgerAnswer, LedgerFile, Level, Scan, WorkspaceLedger } from './protocol'

/** `workspaceMs` caps the read of the focused workspace. Past `rescanChars` characters of changed
 *  paths a refresh scans in full: they go on one command line, which Windows caps at 32,767. */
export type Limits = { workspaceMs: number; rescanChars: number }

export type WorkerDeps = {
  git: Git
  readLevel: () => Promise<Level>
  /** Milliseconds since the epoch. */
  now: () => number
  limits: Limits
}

type WorkspaceRow = HostResult<'workspace.list'>['workspaces'][number]

/** One read of one workspace folder. `scan`: rescan, not only show the cached ledger. */
type Job = { orca: OrcaWorkerApi; deps: WorkerDeps; path: string; pattern: string; scan: boolean; signal: AbortSignal }

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function readCache(job: Job): Promise<{ cache: LedgerCache | null; problem?: string }> {
  try {
    return { cache: cacheOf(await job.orca.storage.get(cacheKey(job.path))) }
  } catch (error) {
    return { cache: null, problem: `The cached ledger was not read: ${message(error)}` }
  }
}

async function writeCache(job: Job, cache: LedgerCache): Promise<string | undefined> {
  try {
    await job.orca.storage.set(cacheKey(job.path), cache)
    return undefined
  } catch (error) {
    return `The ledger was not cached: ${message(error)}`
  }
}

/** The files to rescan since `cache`, or null when only a full scan is right: no cache, no Git, a
 *  rewritten history (the cached commit is no ancestor of HEAD), too many changed files or a changed
 *  .gitignore (it can bring back a file the last scan left out). */
async function changesSince(job: Job, cache: LedgerCache | null, head: string | null): Promise<string[] | null> {
  const { deps, path, signal } = job
  if (cache === null || cache.commit === null || cache.dirty === null || head === null) return null
  if (!(await deps.git.isAncestor(path, cache.commit, signal))) return null
  const since = await deps.git.changedSince(path, cache.commit, signal)
  if (since === null) return null
  // The files dirty at the last scan may be clean now and so missing from the diff.
  const names = [...new Set([...since, ...cache.dirty.map(([file]) => file)])]
  // shortcut: a change to .git/info/exclude, core.excludesFile or a .gitignore above the folder goes unseen, stamp them when users meet it.
  if (names.some((name) => name === '.gitignore' || name.endsWith('/.gitignore'))) return null
  return names.join(' ').length > deps.limits.rescanChars ? null : names
}

/** The files that differ from HEAD now, stamped; none outside Git, null when too many to list. */
async function dirtyOf(job: Job, head: string | null): Promise<Dirty[] | null> {
  if (head === null) return []
  const changed = await job.deps.git.changedSince(job.path, 'HEAD', job.signal)
  return changed === null ? null : stampsOf(job.path, changed)
}

/** `dirty` and the files that changed during the scan, stamped `changed`: those that differ from HEAD
 *  now, and those it read that are gone now, such as an untracked file deleted since. */
async function withScanChanges(job: Job, head: string | null, dirty: Dirty[] | null, files: LedgerFile[]): Promise<Dirty[] | null> {
  const { deps, path, signal } = job
  if (head === null || dirty === null) return dirty
  const known = new Set(dirty.map(([file]) => file))
  const now = await deps.git.changedSince(path, 'HEAD', signal)
  if (now === null) return null
  const read = await stampsOf(path, files.map((entry) => entry.file).filter((file) => !known.has(file)))
  const changed = new Set([...now, ...read.filter(([, stamp]) => stamp === 'gone').map(([file]) => file)].filter((file) => !known.has(file)))
  return [...dirty, ...[...changed].map((file): Dirty => [file, 'changed'])].toSorted(([a], [b]) => (a < b ? -1 : 1))
}

/** The file `ponytail.writeDebt` writes, relative to the workspace folder. */
const REPORT = 'PONYTAIL-DEBT.md'

/** The ledger in git grep's `stdout`; the report is left out, as it repeats the comment text it lists. */
function ledgerOf(stdout: string, pattern: string): LedgerFile[] {
  return parseLedger(stdout, pattern).filter((entry) => entry.file !== REPORT)
}

async function scanFiles(job: Job, cache: LedgerCache | null, head: string | null): Promise<LedgerFile[]> {
  const { deps, path, pattern, signal } = job
  const changed = await changesSince(job, cache, head)
  if (cache === null || changed === null) return ledgerOf(await deps.git.grep(path, pattern, null, signal), pattern)
  if (changed.length === 0) return cache.files
  return merge(cache.files, changed, ledgerOf(await deps.git.grep(path, pattern, changed, signal), pattern))
}

/** Whether a scan is stale already, as the next read would find it (isStale): a file clean before it changed during it, a changed
 *  folder, or changes too many to list. */
function staleScan(after: Dirty[] | null): boolean {
  return after === null || after.some(([, stamp]) => stamp === 'changed' || stamp === 'folder')
}

/** The cached ledger, or, when `job.scan` or there is none for this search, a new scan that is then cached. */
async function readLedger(job: Job): Promise<Scan> {
  const { deps, path, signal } = job
  const read = await readCache(job)
  const cache = read.cache?.pattern === job.pattern ? read.cache : null
  const head = await deps.git.head(path, signal)
  // Taken before the scan: a file that changes during it reads as stale next time, never as current.
  const dirty = await dirtyOf(job, head)
  if (!job.scan && cache !== null) {
    const stale = isStale(cache, head, dirty)
    const { files, commit, scannedAt } = cache
    return { files, commit, scannedAt, stale }
  }
  const files = await scanFiles(job, cache, head)
  const next: LedgerCache = { version: 1, pattern: job.pattern, commit: head, dirty: await withScanChanges(job, head, dirty, files), scannedAt: deps.now(), files }
  const written = await writeCache(job, next)
  const problem = read.problem ?? written
  return { files, commit: head, scannedAt: next.scannedAt, stale: staleScan(next.dirty), ...(problem === undefined ? {} : { cacheProblem: problem }) }
}

/** A row on another host has a path on that machine: a local git would read the wrong folder or none. */
async function readRow(row: WorkspaceRow, job: Omit<Job, 'path'>): Promise<WorkspaceLedger> {
  const { id, name, path, hostId } = row
  if (hostId !== null && hostId !== 'local') return { id, name, path, state: 'remote', hostId }
  // Not AbortSignal.timeout: its timer does not keep the process alive, so the limit could never fire.
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), job.deps.limits.workspaceMs)
  const signal = AbortSignal.any([job.signal, limit.signal])
  // The storage calls take no signal: the read ends at the limit even while one is pending.
  const stopped = new Promise<never>((_resolve, reject) => {
    const stop = () => reject(new Error('stopped: the read took longer than its time limit'))
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
  })
  try {
    return { id, name, path, state: 'read', ...(await Promise.race([readLedger({ ...job, path, signal }), stopped])) }
  } catch (error) {
    return { id, name, path, state: 'failed', error: message(error) }
  } finally {
    clearTimeout(timer)
  }
}

/** The focused workspace is the `workspace.list` row whose id readContext names. */
async function focusOf(job: Omit<Job, 'path'>): Promise<Focus> {
  const { orca } = job
  const context = await orca.host.call('workspace.readContext', undefined)
  if (context === null) return { state: 'none' }
  const { workspaces, truncated } = await orca.host.call('workspace.list', undefined)
  const row = workspaces.find((candidate) => candidate.id === context.workspaceId)
  if (row === undefined) return { state: 'unlisted', name: context.displayName, truncated }
  return readRow(row, job)
}

/** The search of the plugin's settings; settings Orca cannot read leave the default search and a problem. */
async function searchOfSettings(orca: OrcaWorkerApi): Promise<Search> {
  try {
    return searchOf(await orca.settings.get())
  } catch (error) {
    return { pattern: searchOf({}).pattern, problems: [`Search settings not read, the default search is used: ${message(error)}`] }
  }
}

async function ledger(orca: OrcaWorkerApi, deps: WorkerDeps, scan: boolean, signal: AbortSignal): Promise<LedgerAnswer> {
  try {
    const level = await deps.readLevel()
    const { pattern, problems } = await searchOfSettings(orca)
    const focus = await focusOf({ orca, deps, pattern, scan, signal })
    return { ok: true, level, settingsProblems: problems, focus, fetchedAt: deps.now() }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

/** Writes `text` to `file` through a new file renamed over it, so a symlink at `file` is replaced, never followed. */
async function replaceFile(file: string, text: string): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    // 'wx' fails on any existing entry, a symlink included.
    await writeFile(temp, text, { flag: 'wx' })
    await rename(temp, file)
  } catch (error) {
    // The write's own error is the one to report, also when the cleanup fails.
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

/** Rescans the focused workspace and writes its ledger to PONYTAIL-DEBT.md in its folder. */
async function writeDebt(orca: OrcaWorkerApi, deps: WorkerDeps, signal: AbortSignal): Promise<string> {
  const { pattern, problems } = await searchOfSettings(orca)
  const focus = await focusOf({ orca, deps, pattern, scan: true, signal })
  if (focus.state === 'none') return 'PONYTAIL-DEBT.md not written: no workspace is focused.'
  if (focus.state === 'unlisted') return `PONYTAIL-DEBT.md not written: Orca does not list the focused workspace ${focus.name}.`
  if (focus.state === 'remote') return `PONYTAIL-DEBT.md not written: workspace ${focus.name} is on another host.`
  if (focus.state === 'failed') return `PONYTAIL-DEBT.md not written: workspace ${focus.name} was not read: ${focus.error}`
  await replaceFile(join(focus.path, REPORT), debtMarkdown(focus.files))
  const rows = focus.files.flatMap((entry) => entry.rows)
  return [`Wrote PONYTAIL-DEBT.md to ${focus.name}: ${rows.length === 0 ? 'no shortcut debt' : countOf(rows)}.`, ...problems].join(' ')
}

export function createWorker(deps: WorkerDeps) {
  return {
    activate: (orca: OrcaWorkerApi): void => {
      orca.panels.handle('ponytail.ledger', (input, context) => ledger(orca, deps, input?.scan === true, context.signal))
      orca.panels.handle('ponytail.open', (input) => orca.host.call('editor.open', input))
      orca.commands.register('ponytail.writeDebt', (_args, context) => writeDebt(orca, deps, context.signal))
    }
  }
}

const worker = createWorker({
  git: createGit(execFile),
  readLevel: () =>
    readLevel({ env: process.env, platform: process.platform, homedir: homedir(), readFile: (path) => readFile(path, 'utf8') }),
  now: () => Date.now(),
  limits: { workspaceMs: 15_000, rescanChars: 20_000 }
})

export default worker.activate
