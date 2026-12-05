// Reads the output of the command in src/ledger-command.ts (one `path NUL line NUL text LF` record
// per match) and the comment grammar of Ponytail's convention, `<marker>: <ceiling>, <upgrade path>`.
import type { LedgerFile, LedgerRow } from './protocol'

type Marker = { file: string; line: number; text: string }

/** Key combinations, Mac key symbols and words of a note about a keyboard shortcut, not a deferral.
 *  After `ctrl-` or `cmd-` only one key name counts, so `cmd-line` stays debt. */
const KEYBOARD =
  /\b(?:ctrl|cmd)\s*-\s*(?:[a-z0-9]|f[1-9][0-9]?|alt|shift|option|enter|return|esc|escape|tab|space|delete|backspace)\b|\b(?:ctrl|cmd|alt|shift|option|meta)\s*\+\s*\S|[\u2318\u2325\u21E7\u2303]|\b(?:hotkeys?|keybindings?)\b/i

/** Reads the records in sequence, so a newline in a path cannot split one; a malformed record throws. */
function parseMarkers(stdout: string): Marker[] {
  const markers: Marker[] = []
  let at = 0
  while (at < stdout.length) {
    const fileEnd = stdout.indexOf('\0', at)
    const lineEnd = fileEnd < 0 ? -1 : stdout.indexOf('\0', fileEnd + 1)
    const textEnd = lineEnd < 0 ? -1 : stdout.indexOf('\n', lineEnd + 1)
    const line = Number(stdout.slice(fileEnd + 1, lineEnd))
    if (textEnd < 0 || !Number.isInteger(line) || line < 1) throw new Error(`Unexpected git grep output at character ${at}`)
    // trim: indentation and the CR of a CRLF file are not part of the comment.
    markers.push({ file: stdout.slice(at, fileEnd), line, text: stdout.slice(lineEnd + 1, textEnd).trim() })
    at = textEnd + 1
  }
  return markers
}

/** Splits the text after the marker at its first comma; a match git found and `marker` misses throws. */
function rowOf(marker: Marker, regex: RegExp): LedgerRow {
  const match = regex.exec(marker.text)
  if (match === null) throw new Error(`No marker found in ${marker.file}:${marker.line}`)
  // shortcut: the `-->` after a user prefix `<!--` stays in the text (only `*/` is cut), cut it too when someone uses that prefix
  const rest = marker.text.slice(match.index + match[0].length)
  // Only a block comment ends at its first `*/`; in a line comment a `*/` is text, such as a glob.
  const body = (match[1]?.includes('/*') ? (rest.split('*/', 1)[0] ?? '') : rest.replace(/\*\/$/, '')).trim()
  const comma = body.indexOf(',')
  if (comma < 0) return { line: marker.line, ceiling: body, upgrade: '', probableFalseHit: true }
  return {
    line: marker.line,
    ceiling: body.slice(0, comma).trim(),
    upgrade: body.slice(comma + 1).trim(),
    probableFalseHit: KEYBOARD.test(body)
  }
}

/** The ledger in `stdout`, grouped by file in git's order; `pattern` is the one git searched with. */
export function parseLedger(stdout: string, pattern: string): LedgerFile[] {
  const regex = new RegExp(pattern)
  const files = new Map<string, LedgerRow[]>()
  for (const marker of parseMarkers(stdout)) {
    const rows = files.get(marker.file) ?? []
    rows.push(rowOf(marker, regex))
    files.set(marker.file, rows)
  }
  return [...files].map(([file, rows]) => ({ file, rows }))
}
