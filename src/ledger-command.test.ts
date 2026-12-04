// The security boundary: the runner starts only Ponytail's git grep, without a shell, in an absolute
// folder, and the search settings enter its pattern only as checked, quoted parts.
import { assert, test } from 'orca/testing'
import type { JsonValue } from 'orca/worker'
import { createLedgerRunner, searchOf, type ExecFile, type Search } from './ledger-command'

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
  assert.equal(await run('/work/app', searchOf({}).pattern, signal), 'a.ts\u00001\u0000// shortcut: x\n')
  assert.deepEqual(calls, [
    {
      file: 'git',
      args: ['grep', '--no-index', '--exclude-standard', '--color=never', '-n', '-I', '-z', '-E', '-e', '(#|//|/[*]) ?(shortcut|ponytail):'],
      cwd: '/work/app',
      signal,
      shell: false
    }
  ])
})

void test('adds valid settings to the pattern, quoted, and leaves out each invalid one with its problem', () => {
  const prefixes = 'Extra comment prefixes not used: give up to 8, separated by spaces, each 1 to 8 ASCII characters.'
  const word = 'Custom marker word not used: give letters, digits, _ or -, at most 32.'
  const cases: [Record<string, JsonValue>, Search][] = [
    [{}, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [] }],
    [{ commentPrefixes: '', markerWord: '' }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [] }],
    [{ commentPrefixes: '-- %', markerWord: 'TODO' }, { pattern: '(#|//|/[*]|--|%) ?(shortcut|ponytail|TODO):', problems: [] }],
    [{ markerWord: ' TODO ' }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail|TODO):', problems: [] }],
    [{ markerWord: '  ' }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [] }],
    [{ commentPrefixes: ' ^.[$()|*   +?{\\ ' }, { pattern: '(#|//|/[*]|\\^\\.\\[\\$\\(\\)\\|\\*|\\+\\?\\{\\\\) ?(shortcut|ponytail):', problems: [] }],
    [{ commentPrefixes: 'a b c d e f g h i', markerWord: 'TODO' }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail|TODO):', problems: [prefixes] }],
    [{ commentPrefixes: '123456789' }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [prefixes] }],
    [{ commentPrefixes: '§' }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [prefixes] }],
    [{ commentPrefixes: '--', markerWord: 'TO DO' }, { pattern: '(#|//|/[*]|--) ?(shortcut|ponytail):', problems: [word] }],
    [{ markerWord: '-x;rm' }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [word] }],
    [{ markerWord: 'a'.repeat(33) }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [word] }],
    [{ commentPrefixes: 7, markerWord: 7 }, { pattern: '(#|//|/[*]) ?(shortcut|ponytail):', problems: [prefixes, word] }]
  ]
  assert.deepEqual(
    cases.map(([settings]) => searchOf(settings)),
    cases.map(([, search]) => search)
  )
})

void test('reads exit code 1 as no match and maps the other failures to their messages', async () => {
  const signal = new AbortController().signal
  const cases: [Outcome, string][] = [
    [{ error: failure('ENOENT'), stdout: '', stderr: '' }, 'git was not found on PATH, or the folder does not exist'],
    [{ error: failure('ABORT_ERR', 'AbortError'), stdout: '', stderr: '' }, 'stopped: the read took longer than its time limit'],
    [{ error: failure('ERR_CHILD_PROCESS_STDIO_MAXBUFFER'), stdout: '', stderr: '' }, 'more than 1 MiB of matches'],
    [{ error: failure(128), stdout: '', stderr: 'fatal: cannot open directory\nmore\n' }, 'fatal: cannot open directory']
  ]
  const { pattern } = searchOf({})
  assert.equal(await recordingExecFile({ error: failure(1), stdout: '', stderr: '' }).run('/work/app', pattern, signal), '')
  await Promise.all(cases.map(([outcome, text]) => assert.rejects(recordingExecFile(outcome).run('/work/app', pattern, signal), new Error(text))))
})

void test('refuses a relative folder before anything runs', async () => {
  const { calls, run } = recordingExecFile({ error: null, stdout: '', stderr: '' })
  await assert.rejects(run('work/app', searchOf({}).pattern, new AbortController().signal), new Error('Not an absolute path: work/app'))
  assert.deepEqual(calls, [])
})
