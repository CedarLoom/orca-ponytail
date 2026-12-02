// Shows the Ponytail debt ledger the worker reads: the `shortcut:` and `ponytail:` comments of each
// workspace, and the level new Ponytail sessions start at. Read only. Orca compiles the JSX when the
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
import type { LedgerAnswer, Level, WorkspaceLedger } from './protocol'

/** The worker's last answer; null while it loads. */
const answer = atom<LedgerAnswer | null>(null)

/** Counts the loads, so an answer that a later Refresh superseded is dropped. */
let latest = 0

async function request(): Promise<LedgerAnswer> {
  try {
    // The worker reads one workspace after the other within about 100 s.
    return await plugin.request('ponytail.ledger', undefined, { timeoutMs: 120_000 })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function load(): Promise<void> {
  latest += 1
  const mine = latest
  set(answer, null)
  const result = await request()
  if (mine === latest) set(answer, result)
}

export function setup(): void {
  void load()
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

const NOTES: Record<Exclude<WorkspaceLedger['state'], 'read'>, string> = {
  remote: 'Not read: on another host',
  failed: 'Not read',
  'not-read': 'Not read: time limit reached'
}

function WorkspaceRows({ row }: { row: WorkspaceLedger }) {
  if (row.state !== 'read') {
    return (
      <Box>
        <Text muted size="sm">
          {row.state === 'failed' ? `${NOTES.failed}: ${row.error}` : NOTES[row.state]}
        </Text>
      </Box>
    )
  }
  if (row.markers.length === 0) return <Text muted size="sm">No shortcuts.</Text>
  return (
    <List label={`Shortcuts in ${row.name}`}>
      {row.markers.map((marker) => (
        <ListItem key={`${marker.file}:${marker.line}`} title={`${marker.file}:${marker.line}`} description={marker.text} />
      ))}
    </List>
  )
}

function countOf(row: WorkspaceLedger): string {
  if (row.state !== 'read') return 'not read'
  return row.markers.length === 1 ? '1 shortcut' : `${row.markers.length} shortcuts`
}

function Body({ current }: { current: LedgerAnswer | null }) {
  if (current === null) return <Spinner label="Reading the workspaces" />
  if (!current.ok) {
    return (
      <Callout tone="danger" title="The ledger could not be read">
        {current.error}
      </Callout>
    )
  }
  if (current.workspaces.length === 0) return <EmptyState title="No workspaces" description="Orca lists no open workspaces." />
  return (
    <Stack gap="sm">
      {current.truncated ? <Text muted size="sm">Orca listed only part of the workspaces.</Text> : null}
      {current.workspaces.map((row) => (
        <Collapsible key={row.id} title={row.name} description={`${countOf(row)}, ${row.path}`} defaultOpen={row.state === 'read' && row.markers.length > 0}>
          <WorkspaceRows row={row} />
        </Collapsible>
      ))}
    </Stack>
  )
}

function Subtitle({ current }: { current: LedgerAnswer | null }) {
  if (current === null || !current.ok) return null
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
        <IconButton icon="refresh" label="Refresh" variant="ghost" onPress={load} />
      </Row>
      {current !== null && current.ok ? <LevelLine level={current.level} /> : null}
      <Body current={current} />
      <Text muted size="sm">
        Read-only view.
      </Text>
    </Stack>
  )
}
