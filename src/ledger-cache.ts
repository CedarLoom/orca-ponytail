// The last ledger of a workspace, kept in the plugin's own storage (`storage:own`) with what it was
// built from: the search pattern, the commit HEAD named and the files that differed from HEAD then,
// each with its size and modification time. A later read tells from them whether the ledger is
// stale, and a refresh rescans only what changed.
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { JsonValue } from 'orca/worker'
import type { LedgerFile } from './protocol'

/** A file that differed from HEAD, and its `size:mtime`; `gone` when it could not be read, `folder`
 *  for a folder (a nested repository), whose files are not stamped, `changed` for a file that changed
 *  during the scan. */
export type Dirty = [file: string, stamp: string]

export type LedgerCache = {
  version: 1
  pattern: string
  /** null: the folder is not in Git, or has no commit. */
  commit: string | null
  /** Sorted by file; null when they were too many to list. */
  dirty: Dirty[] | null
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
    typeof value['line'] === 'number' &&
    Number.isInteger(value['line']) &&
    value['line'] >= 1 &&
    typeof value['ceiling'] === 'string' &&
    typeof value['upgrade'] === 'string' &&
    typeof value['probableFalseHit'] === 'boolean'
  )
}

// A path in the workspace folder, as git lists it (with `/` on every platform): a stored one becomes a pathspec of `git grep
// --no-index`, which does not keep a pathspec inside the folder, so none is empty, absolute, a step out or holds a backslash.
function isPath(value: JsonValue | undefined): boolean {
  return (
    typeof value === 'string' &&
    value !== '' &&
    !value.includes('\0') &&
    !value.startsWith('/') &&
    !value.includes('\\') &&
    !(process.platform === 'win32' && /^[A-Za-z]:/.test(value)) &&
    !value.split('/').includes('..')
  )
}

function isFile(value: JsonValue): boolean {
  return isObject(value) && isPath(value['file']) && Array.isArray(value['rows']) && value['rows'].every(isRow)
}

function isDirty(value: JsonValue): boolean {
  return Array.isArray(value) && value.length === 2 && isPath(value[0]) && typeof value[1] === 'string'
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
    (dirty === null || (Array.isArray(dirty) && dirty.every(isDirty))) &&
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
        return [file, info.isDirectory() ? 'folder' : `${info.size}:${info.mtimeMs}`]
      } catch {
        // A deleted file, or one that cannot be read: either way git grep finds nothing in it.
        return [file, 'gone']
      }
    })
  )
}

/** Whether HEAD or a file changed since `cache`, from the HEAD and the stamps of the dirty files now.
 *  A changed folder's files have no stamps, and a list too long has none: whether they changed again
 *  is unknown, so it is stale. */
export function isStale(cache: LedgerCache, head: string | null, dirty: readonly Dirty[] | null): boolean {
  if (cache.dirty === null || dirty === null || dirty.some(([, stamp]) => stamp === 'folder')) return true
  return cache.commit !== head || JSON.stringify(cache.dirty) !== JSON.stringify(dirty)
}

/** `cached` with the rows of the `rescanned` files and folders replaced by `found`, sorted by file as
 *  git sorts them (by bytes). */
export function merge(cached: readonly LedgerFile[], rescanned: readonly string[], found: readonly LedgerFile[]): LedgerFile[] {
  const folders = rescanned.map((name) => (name.endsWith('/') ? name : `${name}/`))
  const files = new Set(rescanned)
  const kept = cached.filter((entry) => !files.has(entry.file) && !folders.some((folder) => entry.file.startsWith(folder)))
  return [...kept, ...found].toSorted((a, b) => Buffer.compare(Buffer.from(a.file), Buffer.from(b.file)))
}
