// The security boundary: the runner starts only Ponytail's git grep, without a shell, in an absolute folder.
import { assert, test } from 'orca/testing'
import { createLedgerRunner, type ExecFile } from './ledger-command'

type Call = { file: string; args: string[]; cwd: string; signal: AbortSignal; shell: boolean }
type Outcome = { error: (Error & { code?: string | number }) | null; stdout: string; stderr: string }

function recordingExecFile(outcome: Outcome) {
  const calls: Call[] = []
  const execFile: ExecFile = (file, args, options, callback) => {
    calls.push({ file, args: [...args], cwd: options.cwd, signal: options.signal, shell: options.shell })
    callback(outcome.error, outcome.stdout, outcome.stderr)
    return undefined
  }
  return { calls, run: createLedgerRunner(execFile) }
}

function failure(code: string | number, name = 'Error'): Error & { code: string | number } {
  return Object.assign(new Error(`failed with ${code}`), { code, name })
}

void test('runs exactly the git grep of /ponytail-debt in the workspace folder, without a shell', async () => {
  const { calls, run } = recordingExecFile({ error: null, stdout: 'a.ts\u00001\u0000// shortcut: x\n', stderr: '' })
  const signal = new AbortController().signal
  assert.equal(await run('/work/app', signal), 'a.ts\u00001\u0000// shortcut: x\n')
  assert.deepEqual(calls, [
    {
      file: 'git',
      args: ['grep', '--no-index', '--exclude-standard', '--color=never', '-n', '-I', '-z', '-E', '(#|//|/[*]) ?(shortcut|ponytail):'],
      cwd: '/work/app',
      signal,
      shell: false
    }
  ])
})

void test('reads exit code 1 as no match and maps the other failures to their messages', async () => {
  const signal = new AbortController().signal
  const cases: [Outcome, string][] = [
    [{ error: failure('ENOENT'), stdout: '', stderr: '' }, 'git was not found on PATH, or the folder does not exist'],
    [{ error: failure('ABORT_ERR', 'AbortError'), stdout: '', stderr: '' }, 'stopped: the read took longer than its time limit'],
    [{ error: failure('ERR_CHILD_PROCESS_STDIO_MAXBUFFER'), stdout: '', stderr: '' }, 'more than 1 MiB of matches'],
    [{ error: failure(128), stdout: '', stderr: 'fatal: cannot open directory\nmore\n' }, 'fatal: cannot open directory']
  ]
  assert.equal(await recordingExecFile({ error: failure(1), stdout: '', stderr: '' }).run('/work/app', signal), '')
  await Promise.all(cases.map(([outcome, text]) => assert.rejects(recordingExecFile(outcome).run('/work/app', signal), new Error(text))))
})

void test('refuses a relative folder before anything runs', async () => {
  const { calls, run } = recordingExecFile({ error: null, stdout: '', stderr: '' })
  await assert.rejects(run('work/app', new AbortController().signal), new Error('Not an absolute path: work/app'))
  assert.deepEqual(calls, [])
})
