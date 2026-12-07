// Shows the Ponytail debt ledger the worker reads: the `shortcut:` and `ponytail:` comments of the
// focused workspace, one row per marker with its ceiling and upgrade path, grouped by file and
// counted at the end, and the level new Ponytail sessions start at. On open it shows the cached
// ledger with its age, commit and a stale mark; Refresh rescans. Orca compiles the JSX when the
// panel loads.
import {
  atom,
  Box,
  Callout,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  List,
  ListItem,
  plugin,
  read,
  RelativeTime,
  Row,
  set,
  Spinner,
  Stack,
  Text
} from 'orca'
import type { Focus, LedgerAnswer, LedgerFile, LedgerRow, Level, Scan } from './protocol'

/** The worker's last answer; null while it loads. */
const answer = atom<LedgerAnswer | null>(null)

/** Counts the loads, so an answer that a later Refresh superseded is dropped. */
let latest = 0

async function request(scan: boolean): Promise<LedgerAnswer> {
  try {
    // The default request time limit (30 s) covers the worker's one read of at most 15 s.
    return await plugin.request('ponytail.ledger', { scan })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** `scan`: rescan; else the cached ledger. */
async function load(scan: boolean): Promise<void> {
  latest += 1
  const mine = latest
  set(answer, null)
  const result = await request(scan)
  if (mine === latest) set(answer, result)
}

export function setup(): void {
  void load(false)
}

const SOURCES: Record<Level['source'], string> = {
  environment: 'from PONYTAIL_DEFAULT_MODE',
  config: 'from config.json',
  default: "Ponytail's default"
}

function LevelLine({ level }: { level: Level }) {
  return (
    <Stack gap="xs">
      <Text size="sm">{`Default level: ${level.level}, ${SOURCES[level.source]}`}</Text>
      {level.problem === undefined ? null : (
        <Callout tone="warning" title="Ponytail's config file was not used">
          {level.problem}
        </Callout>
      )}
    </Stack>
  )
}

function SettingsProblems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null
  return (
    <Callout tone="warning" title="A search setting was not used">
      <Stack gap="xs">
        {problems.map((problem) => (
          <Text key={problem} size="sm">
            {problem}
          </Text>
        ))}
      </Stack>
    </Callout>
  )
}

/** "2 markers, 1 with no trigger" */
function countOf(rows: LedgerRow[]): string {
  const noTrigger = rows.filter((row) => row.upgrade === '').length
  return `${rows.length === 1 ? '1 marker' : `${rows.length} markers`}, ${noTrigger} with no trigger`
}

function rowText(row: LedgerRow): string {
  const upgrade = row.upgrade === '' ? 'no-trigger' : `upgrade: ${row.upgrade}`
  return `ceiling: ${row.ceiling}, ${upgrade}${row.probableFalseHit ? ', probable false hit' : ''}`
}

function ScanState({ scan }: { scan: Scan }) {
  return (
    <Stack gap="xs">
      {scan.stale ? (
        <Callout tone="warning" title="Out of date">
          HEAD, a file or the search changed since this scan. Refresh rescans the changed files.
        </Callout>
      ) : null}
      {scan.commit === null ? <Note text="Not a Git folder with commits: changes are not tracked, and Refresh rescans the whole folder." /> : null}
      {scan.cacheProblem === undefined ? null : (
        <Callout tone="warning" title="Cache not available">
          {scan.cacheProblem}
        </Callout>
      )}
    </Stack>
  )
}

function Files({ name, files }: { name: string; files: LedgerFile[] }) {
  const rows = files.flatMap((entry) => entry.rows)
  return (
    <Stack gap="sm">
      <Text size="sm">{`Workspace: ${name}`}</Text>
      {files.map((entry) => (
        <Collapsible key={entry.file} title={entry.file} description={countOf(entry.rows)} defaultOpen>
          <List label={`Shortcuts in ${entry.file}`}>
            {entry.rows.map((row) => (
              <ListItem key={row.line} title={`${entry.file}:${row.line}`} description={rowText(row)} />
            ))}
          </List>
        </Collapsible>
      ))}
      <Text size="sm">{rows.length === 0 ? 'No shortcut debt. Clean ledger.' : `${countOf(rows)}.`}</Text>
    </Stack>
  )
}

function Note({ text }: { text: string }) {
  return (
    <Text muted size="sm">
      {text}
    </Text>
  )
}

function FocusBody({ focus }: { focus: Focus }) {
  if (focus.state === 'none') return <EmptyState title="No workspace focused" description="Focus a workspace in Orca, then press Refresh." />
  if (focus.state === 'unlisted') {
    return (
      <Note
        text={`Orca does not list the focused workspace ${focus.name}${focus.truncated ? ': Orca listed only part of its workspaces' : ''}. Press Refresh to try again.`}
      />
    )
  }
  if (focus.state === 'remote') return <Note text={`Workspace ${focus.name} is on another host; the ledger reads local folders only.`} />
  if (focus.state === 'failed') return <Note text={`Workspace ${focus.name} was not read: ${focus.error}`} />
  return (
    <Stack gap="sm">
      <ScanState scan={focus} />
      <Files name={focus.name} files={focus.files} />
    </Stack>
  )
}

function Body({ current }: { current: LedgerAnswer | null }) {
  if (current === null) return <Spinner label="Reading the focused workspace" />
  if (!current.ok) {
    return (
      <Callout tone="danger" title="The ledger could not be read">
        {current.error}
      </Callout>
    )
  }
  return (
    <Stack gap="sm">
      <SettingsProblems problems={current.settingsProblems} />
      <FocusBody focus={current.focus} />
    </Stack>
  )
}

function Subtitle({ current }: { current: LedgerAnswer | null }) {
  if (current === null || !current.ok) return null
  const { focus } = current
  if (focus.state === 'read') {
    return (
      <Text muted size="sm">
        Scanned <RelativeTime at={focus.scannedAt} />
        {focus.commit === null ? '' : ` at ${focus.commit.slice(0, 7)}`}
      </Text>
    )
  }
  return (
    <Text muted size="sm">
      Updated <RelativeTime at={current.fetchedAt} />
    </Text>
  )
}

export default function Panel() {
  const current = read(answer)
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Box gap="none">
          <Heading>Shortcut debt</Heading>
          <Subtitle current={current} />
        </Box>
        <IconButton icon="refresh" label="Refresh" variant="ghost" onPress={() => load(true)} />
      </Row>
      {current !== null && current.ok ? <LevelLine level={current.level} /> : null}
      <Body current={current} />
      <Text muted size="sm">
        Read-only view.
      </Text>
    </Stack>
  )
}
