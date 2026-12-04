// The only command the plugin runs: Ponytail's own /ponytail-debt search, `git grep` over one
// workspace folder, without a shell. It reads files and writes nothing. The plugin's two search
// settings enter its pattern here, checked and quoted.
import type { ExecFileException } from 'node:child_process'
import { isAbsolute } from 'node:path'
import type { JsonValue } from 'orca/worker'

/** The one call shape of `execFile` from node:child_process the runner makes; tests pass a fake. */
export type ExecFile = (
  file: string,
  args: readonly string[],
  options: { cwd: string; signal: AbortSignal; shell: false; maxBuffer: number; encoding: 'utf8'; windowsHide: boolean },
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void
) => unknown

/** Searches the folder `cwd` for `pattern` (from `searchOf`) and resolves with git's stdout; `signal` is the only time limit. */
export type RunLedger = (cwd: string, pattern: string, signal: AbortSignal) => Promise<string>

/** `-z` ends the path and the line number with NUL, so a `:` in either cannot shift the fields;
 *  `-e` makes the pattern after it a pattern, never an option. */
const LEDGER_ARGS: readonly string[] = ['grep', '--no-index', '--exclude-standard', '--color=never', '-n', '-I', '-z', '-E', '-e']
const MAX_OUTPUT_BYTES = 1024 * 1024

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

function failureText(error: ExecFileException, stderr: string): string {
  if (error.code === 'ENOENT') return 'git was not found on PATH, or the folder does not exist'
  if (error.name === 'AbortError') return 'stopped: the read took longer than its time limit'
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'more than 1 MiB of matches'
  return stderr.trim().split('\n')[0] || error.message
}

export function createLedgerRunner(execFile: ExecFile): RunLedger {
  return (cwd, pattern, signal) =>
    new Promise((resolve, reject) => {
      if (!isAbsolute(cwd)) {
        reject(new Error(`Not an absolute path: ${cwd}`))
        return
      }
      const options = { cwd, signal, shell: false, maxBuffer: MAX_OUTPUT_BYTES, encoding: 'utf8', windowsHide: true } as const
      execFile('git', [...LEDGER_ARGS, pattern], options, (error, stdout, stderr) => {
        if (error === null) resolve(stdout)
        // git grep exits 1 when nothing matches.
        else if (error.code === 1) resolve('')
        else reject(new Error(failureText(error, stderr)))
      })
    })
}
