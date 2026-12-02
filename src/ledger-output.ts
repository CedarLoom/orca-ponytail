// Reads the output of the command in src/ledger-command.ts: one `path NUL line NUL text LF` record per match.
import type { Marker } from './protocol'

/** Reads the records in sequence, so a newline in a path cannot split one; a malformed record throws. */
export function parseMarkers(stdout: string): Marker[] {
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
