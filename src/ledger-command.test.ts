// The security boundary: the plugin starts only its fixed git commands, without a shell, in an
// absolute folder; the search settings enter the pattern only as checked, quoted parts, and a
// commit only as a full commit id.
import { assert, test } from 'orca/testing'
import type { JsonValue } from 'orca/worker'
import { createGit, searchOf, type ExecFile, type Search } from './ledger-command'

type Call = { file: string; args: string[]; cwd: string; locale: string | undefined; signal: AbortSignal; shell: boolean }
type Outcome = { error: (Error & { code?: string | number }) | null; stdout: string; stderr: string }

function recordingExecFile(outcome: Outcome) {
  const calls: Call[] = []
  const execFile: ExecFile = (file, args, options, callback) => {
    calls.push({ file, args: [...args], cwd: options.cwd, locale: options.env['LC_ALL'], signal: options.signal, shell: options.shell })
    callback(outcome.error, outcome.stdout, outcome.stderr)
    return undefined
  }
  const git = createGit(execFile)
  return { calls, git, run: (cwd: string, pattern: string, signal: AbortSignal) => git.grep(cwd, pattern, null, signal) }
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
      locale: 'C',
      signal,
      shell: false
    }
  ])
})

void test('runs the reads of a refresh with their fixed arguments, the files after -- and taken literally', async () => {
  const { calls, git } = recordingExecFile({ error: null, stdout: 'a.ts\u0000x*.ts\u0000', stderr: '' })
  const signal = new AbortController().signal
  const commit = 'a'.repeat(40)
  await git.grep('/work/app', '(#|//|/[*]) ?(shortcut|ponytail):', ['x*.ts', '-n'], signal)
  assert.equal(await git.head('/work/app', signal), 'a.ts\u0000x*.ts\u0000')
  assert.deepEqual(await git.changedSince('/work/app', commit, signal), ['a.ts', 'x*.ts'])
  assert.equal(await git.isAncestor('/work/app', commit, signal), true)
  assert.deepEqual(
    calls.map((call) => call.args),
    [
      ['--literal-pathspecs', 'grep', '--no-index', '--exclude-standard', '--color=never', '-n', '-I', '-z', '-E', '-e', '(#|//|/[*]) ?(shortcut|ponytail):', '--', 'x*.ts', '-n'],
      ['rev-parse', '--verify', '--quiet', 'HEAD'],
      ['-c', 'core.fsmonitor=false', 'diff-index', '--name-only', '--no-renames', '--relative', '-z', commit, '--'],
      ['-c', 'core.fsmonitor=false', 'ls-files', '--others', '--exclude-standard', '-z'],
      ['merge-base', '--is-ancestor', commit, 'HEAD']
    ]
  )
})

void test('refuses a commit that is not HEAD or a full commit id before anything runs', async () => {
  const { calls, git } = recordingExecFile({ error: null, stdout: '', stderr: '' })
  const signal = new AbortController().signal
  await assert.rejects(git.changedSince('/work/app', '--output=/tmp/x', signal), new Error('Not a commit id: --output=/tmp/x'))
  await assert.rejects(git.isAncestor('/work/app', 'abc123', signal), new Error('Not a commit id: abc123'))
  await assert.rejects(git.grep('/work/app', '(#|//|/[*]) ?(shortcut|ponytail):', [], signal), new Error('No files to search'))
  assert.deepEqual(calls, [])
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

void test('reads exit code 1 as no match, no repository as no commit, too many names as null, and maps the other failures to their messages', async () => {
  const signal = new AbortController().signal
  const cases: [Outcome, string][] = [
    [{ error: failure('ENOENT'), stdout: '', stderr: '' }, 'git was not found on PATH, or the folder does not exist'],
    [{ error: failure('ABORT_ERR', 'AbortError'), stdout: '', stderr: '' }, 'stopped: the read took longer than its time limit'],
    [{ error: failure('ERR_CHILD_PROCESS_STDIO_MAXBUFFER'), stdout: '', stderr: '' }, 'git printed more than its output limit'],
    [{ error: failure(128), stdout: '', stderr: 'fatal: cannot open directory\nmore\n' }, 'fatal: cannot open directory']
  ]
  const { pattern } = searchOf({})
  assert.equal(await recordingExecFile({ error: failure(1), stdout: '', stderr: '' }).run('/work/app', pattern, signal), '')
  assert.equal(await recordingExecFile({ error: failure(128), stdout: '', stderr: 'fatal: not a git repository\n' }).git.head('/work/app', signal), null)
  assert.equal(await recordingExecFile({ error: failure(1), stdout: '', stderr: '' }).git.head('/work/app', signal), null)
  await assert.rejects(
    recordingExecFile({ error: failure(128), stdout: '', stderr: "fatal: detected dubious ownership in repository at '/work/app'\n" }).git.head('/work/app', signal),
    new Error("fatal: detected dubious ownership in repository at '/work/app'")
  )
  assert.equal(await recordingExecFile({ error: failure('ERR_CHILD_PROCESS_STDIO_MAXBUFFER'), stdout: '', stderr: '' }).git.changedSince('/work/app', 'HEAD', signal), null)
  assert.equal(await recordingExecFile({ error: failure(1), stdout: '', stderr: '' }).git.isAncestor('/work/app', 'a'.repeat(40), signal), false)
  await assert.rejects(
    recordingExecFile({ error: failure(128), stdout: '', stderr: 'fatal: bad object\n' }).git.changedSince('/work/app', 'a'.repeat(40), signal),
    new Error('fatal: bad object')
  )
  await Promise.all(cases.map(([outcome, text]) => assert.rejects(recordingExecFile(outcome).run('/work/app', pattern, signal), new Error(text))))
})

void test('refuses a relative folder before anything runs', async () => {
  const { calls, run } = recordingExecFile({ error: null, stdout: '', stderr: '' })
  await assert.rejects(run('work/app', searchOf({}).pattern, new AbortController().signal), new Error('Not an absolute path: work/app'))
  assert.deepEqual(calls, [])
})
