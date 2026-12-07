// The last ledger of a workspace, kept in the plugin's own storage (`storage:own`) with what it was
// built from: the search pattern, the commit HEAD named and the files that differed from HEAD then,
// each with its size and modification time. A later read tells from them whether the ledger is
// stale, and a refresh rescans only what changed.
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { JsonValue } from 'orca/worker'
import type { LedgerFile } from './protocol'

/** A file that differed from HEAD, and its `size:mtime`, or `gone` when it could not be read. */
export type Dirty = [file: string, stamp: string]

export type LedgerCache = {
  version: 1
  pattern: string
  /** null: the folder is not in Git, or has no commit. */
  commit: string | null
  /** Sorted by file. */
  dirty: Dirty[]
  /** Milliseconds since the epoch. */
  scannedAt: number
  files: LedgerFile[]
}

export function cacheKey(path: string): string {
  return `ledger:${path}`
}

type Fields = { [key: string]: JsonValue }

function isObject(value: JsonValue | undefined): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRow(value: JsonValue): boolean {
  return (
    isObject(value) &&
    Number.isInteger(value['line']) &&
    typeof value['ceiling'] === 'string' &&
    typeof value['upgrade'] === 'string' &&
    typeof value['probableFalseHit'] === 'boolean'
  )
}

function isFile(value: JsonValue): boolean {
  return isObject(value) && typeof value['file'] === 'string' && Array.isArray(value['rows']) && value['rows'].every(isRow)
}

function isDirty(value: JsonValue): boolean {
  return Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string')
}

function isCommit(value: JsonValue | undefined): boolean {
  return value === null || (typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value))
}

function isCache(value: JsonValue | null): value is LedgerCache {
  if (!isObject(value)) return false
  const { version, pattern, commit, dirty, scannedAt, files } = value
  return (
    version === 1 &&
    typeof pattern === 'string' &&
    isCommit(commit) &&
    Array.isArray(dirty) &&
    dirty.every(isDirty) &&
    typeof scannedAt === 'number' &&
    Array.isArray(files) &&
    files.every(isFile)
  )
}

/** The stored cache, or null when it is missing or not of this shape (the caller then scans in full). */
export function cacheOf(value: JsonValue | null): LedgerCache | null {
  return isCache(value) ? value : null
}

/** Each file under `root` with its stamp, sorted by file. */
export async function stampsOf(root: string, files: readonly string[]): Promise<Dirty[]> {
  return Promise.all(
    files.toSorted().map(async (file): Promise<Dirty> => {
      try {
        const info = await lstat(join(root, file))
        return [file, `${info.size}:${info.mtimeMs}`]
      } catch {
        // A deleted file, or one that cannot be read: either way git grep finds nothing in it.
        return [file, 'gone']
      }
    })
  )
}

/** `cached` with the rows of the `rescanned` files replaced by `found`, sorted by file as git sorts them. */
export function merge(cached: readonly LedgerFile[], rescanned: readonly string[], found: readonly LedgerFile[]): LedgerFile[] {
  // A rescanned folder (an untracked nested repository) yields files of other names: theirs go too.
  const replaced = new Set([...rescanned, ...found.map((entry) => entry.file)])
  return [...cached.filter((entry) => !replaced.has(entry.file)), ...found].toSorted((a, b) => (a.file < b.file ? -1 : 1))
}
