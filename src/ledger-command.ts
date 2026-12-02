// The only command the plugin runs: Ponytail's own /ponytail-debt search, `git grep` over one
// workspace folder, without a shell. It reads files and writes nothing.
import type { ExecFileException } from 'node:child_process'
import { isAbsolute } from 'node:path'

/** The one call shape of `execFile` from node:child_process the runner makes; tests pass a fake. */
export type ExecFile = (
  file: string,
  args: readonly string[],
  options: { cwd: string; signal: AbortSignal; shell: false; maxBuffer: number; encoding: 'utf8'; windowsHide: boolean },
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void
) => unknown

/** Searches the folder `cwd` and resolves with git's stdout; `signal` is the only time limit. */
export type RunLedger = (cwd: string, signal: AbortSignal) => Promise<string>

/** `-z` ends the path and the line number with NUL, so a `:` in either cannot shift the fields. */
export const LEDGER_ARGS: readonly string[] = [
  'grep',
  '--no-index',
  '--exclude-standard',
  '--color=never',
  '-n',
  '-I',
  '-z',
  '-E',
  '(#|//|/[*]) ?(shortcut|ponytail):'
]
const MAX_OUTPUT_BYTES = 1024 * 1024

function failureText(error: ExecFileException, stderr: string): string {
  if (error.code === 'ENOENT') return 'git was not found on PATH, or the folder does not exist'
  if (error.name === 'AbortError') return 'stopped: the read took longer than its time limit'
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'more than 1 MiB of matches'
  return stderr.trim().split('\n')[0] || error.message
}

export function createLedgerRunner(execFile: ExecFile): RunLedger {
  return (cwd, signal) =>
    new Promise((resolve, reject) => {
      if (!isAbsolute(cwd)) {
        reject(new Error(`Not an absolute path: ${cwd}`))
        return
      }
      const options = { cwd, signal, shell: false, maxBuffer: MAX_OUTPUT_BYTES, encoding: 'utf8', windowsHide: true } as const
      execFile('git', LEDGER_ARGS, options, (error, stdout, stderr) => {
        if (error === null) resolve(stdout)
        // git grep exits 1 when nothing matches.
        else if (error.code === 1) resolve('')
        else reject(new Error(failureText(error, stderr)))
      })
    })
}
