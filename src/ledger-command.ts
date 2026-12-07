// The only commands the plugin runs, each a fixed `git` argument list in one workspace folder,
// without a shell: Ponytail's own /ponytail-debt search (`git grep`) and the reads that tell which
// files changed since a scan. None of them writes. The plugin's two search settings enter the
// search pattern here, checked and quoted.
import type { ExecFileException } from 'node:child_process'
import { isAbsolute } from 'node:path'
import type { JsonValue } from 'orca/worker'

/** The one call shape of `execFile` from node:child_process the runner makes; tests pass a fake. */
export type ExecFile = (
  file: string,
  args: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal; shell: false; maxBuffer: number; encoding: 'utf8'; windowsHide: boolean },
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void
) => unknown

/** The git commands, each in the absolute folder `cwd`; `signal` is the only time limit. */
export type Git = {
  /** git grep's stdout for `pattern` (from `searchOf`): in the whole folder, or in `files` only (not empty). */
  grep: (cwd: string, pattern: string, files: readonly string[] | null, signal: AbortSignal) => Promise<string>
  /** The commit HEAD names; null outside Git or before the first commit. Rejects when git refuses
   *  the repository, such as one of another owner. */
  head: (cwd: string, signal: AbortSignal) => Promise<string | null>
  /** The files under `cwd` that differ from `commit` (`HEAD` or a full commit id), and the untracked ones,
   *  relative to `cwd`; null when they are too many to list. */
  changedSince: (cwd: string, commit: string, signal: AbortSignal) => Promise<string[] | null>
  /** Whether `commit` is HEAD or one of its ancestors; false when the commit is gone. */
  isAncestor: (cwd: string, commit: string, signal: AbortSignal) => Promise<boolean>
}

/** `-z` ends the path and the line number with NUL, so a `:` in either cannot shift the fields;
 *  `-e` makes the pattern after it a pattern, never an option. */
const LEDGER_ARGS: readonly string[] = ['grep', '--no-index', '--exclude-standard', '--color=never', '-n', '-I', '-z', '-E', '-e']
const MAX_OUTPUT_BYTES = 1024 * 1024
/** File name lists: a folder of many untracked files stays readable. */
const MAX_NAMES_BYTES = 16 * 1024 * 1024
const COMMIT = /^(?:HEAD|[0-9a-f]{40}|[0-9a-f]{64})$/
/** The reads of the index: a `core.fsmonitor` hook the repository configures would run otherwise. */
const NO_HOOK = ['-c', 'core.fsmonitor=false']
const OUTPUT_LIMIT = 'git printed more than its output limit'

/** The pattern of `git grep -E` and of the parser, and why a setting was left out of it. */
export type Search = { pattern: string; problems: string[] }

const PREFIX_PROBLEM = 'Extra comment prefixes not used: give up to 8, separated by spaces, each 1 to 8 ASCII characters.'
const WORD_PROBLEM = 'Custom marker word not used: give letters, digits, _ or -, at most 32.'

/** The setting `commentPrefixes` as quoted pattern parts; undefined when it is not valid. */
function prefixesOf(value: JsonValue | undefined): string[] | undefined {
  if (value === undefined) return []
  if (typeof value !== 'string') return undefined
  const prefixes = value.split(/\s+/).filter((prefix) => prefix !== '')
  if (prefixes.length > 8 || !prefixes.every((prefix) => /^[!-~]{1,8}$/.test(prefix))) return undefined
  // The characters special in a POSIX extended expression; git grep -E and RegExp then both read them literally.
  return prefixes.map((prefix) => prefix.replace(/[\^.[$()|*+?{\\]/g, '\\$&'))
}

/** The setting `markerWord` as a pattern part; undefined when it is not valid. */
function wordOf(value: JsonValue | undefined): string[] | undefined {
  if (value === undefined) return []
  if (typeof value !== 'string') return undefined
  const word = value.trim()
  if (word === '') return []
  return /^[A-Za-z0-9_-]{1,32}$/.test(word) ? [word] : undefined
}

/** Ponytail's pattern with the valid settings added; an invalid setting is left out and named in `problems`. */
export function searchOf(settings: Record<string, JsonValue>): Search {
  const prefixes = prefixesOf(settings['commentPrefixes'])
  const word = wordOf(settings['markerWord'])
  return {
    pattern: `(${['#', '//', '/[*]', ...(prefixes ?? [])].join('|')}) ?(${['shortcut', 'ponytail', ...(word ?? [])].join('|')}):`,
    problems: [...(prefixes === undefined ? [PREFIX_PROBLEM] : []), ...(word === undefined ? [WORD_PROBLEM] : [])]
  }
}

type Exit = { code: number; stdout: string; stderr: string }

function failureText(error: ExecFileException): string {
  if (error.code === 'ENOENT') return 'git was not found on PATH, or the folder does not exist'
  if (error.name === 'AbortError') return 'stopped: the read took longer than its time limit'
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return OUTPUT_LIMIT
  return error.message
}

/** Resolves with any exit code; rejects when git did not run to its end. LC_ALL=C: git's messages in
 *  English, so that `head` can tell them apart. */
function runner(execFile: ExecFile) {
  return (cwd: string, args: readonly string[], signal: AbortSignal, maxBuffer = MAX_OUTPUT_BYTES) =>
    new Promise<Exit>((resolve, reject) => {
      if (!isAbsolute(cwd)) {
        reject(new Error(`Not an absolute path: ${cwd}`))
        return
      }
      const options = { cwd, env: { ...process.env, LC_ALL: 'C' }, signal, shell: false, maxBuffer, encoding: 'utf8', windowsHide: true } as const
      execFile('git', args, options, (error, stdout, stderr) => {
        if (error === null) resolve({ code: 0, stdout, stderr })
        else if (typeof error.code === 'number') resolve({ code: error.code, stdout, stderr })
        else reject(new Error(failureText(error)))
      })
    })
}

function failed(exit: Exit): Error {
  return new Error(exit.stderr.trim().split('\n')[0] || `git exited with code ${exit.code}`)
}

/** NUL-ended names, as `-z` prints them. */
function names(exit: Exit): string[] {
  if (exit.code !== 0) throw failed(exit)
  return exit.stdout.split('\0').filter((name) => name !== '')
}

function checkCommit(commit: string): void {
  if (!COMMIT.test(commit)) throw new Error(`Not a commit id: ${commit}`)
}

export function createGit(execFile: ExecFile): Git {
  const run = runner(execFile)
  return {
    grep: async (cwd, pattern, files, signal) => {
      if (files?.length === 0) throw new Error('No files to search')
      // --literal-pathspecs: a file named `*.ts` or `:(glob)x` is that file, not a pattern.
      const args = files === null ? [...LEDGER_ARGS, pattern] : ['--literal-pathspecs', ...LEDGER_ARGS, pattern, '--', ...files]
      const exit = await run(cwd, args, signal)
      // git grep exits 1 when nothing matches.
      if (exit.code === 0 || exit.code === 1) return exit.stdout
      throw failed(exit)
    },
    head: async (cwd, signal) => {
      const exit = await run(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'], signal)
      if (exit.code === 0) return exit.stdout.trim()
      // 1: no commit yet. Another 128, such as a repository of another owner, is no answer.
      if (exit.code === 1 || /^fatal: not a git repository/m.test(exit.stderr)) return null
      throw failed(exit)
    },
    changedSince: async (cwd, commit, signal) => {
      checkCommit(commit)
      const list = async (args: string[]) => {
        try {
          return names(await run(cwd, [...NO_HOOK, ...args], signal, MAX_NAMES_BYTES))
        } catch (error) {
          if (error instanceof Error && error.message === OUTPUT_LIMIT) return null
          throw error
        }
      }
      // diff-index, not diff: porcelain diff refreshes and rewrites .git/index. A file whose index
      // entry is only out of date counts as changed. --no-renames: a renamed file is its old and its
      // new name, so the rows of the old one go.
      const diff = await list(['diff-index', '--name-only', '--no-renames', '--relative', '-z', commit, '--'])
      // An untracked nested repository is one entry, its folder with a trailing `/`.
      const untracked = diff === null ? null : await list(['ls-files', '--others', '--exclude-standard', '-z'])
      return diff === null || untracked === null ? null : [...new Set([...diff, ...untracked])]
    },
    isAncestor: async (cwd, commit, signal) => {
      checkCommit(commit)
      const exit = await run(cwd, ['merge-base', '--is-ancestor', commit, 'HEAD'], signal)
      // 1: not an ancestor; 128: the commit is gone, such as after a rewrite and gc.
      return exit.code === 0
    }
  }
}
