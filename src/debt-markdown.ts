// The ledger as text: the row and count lines the panel shows, and PONYTAIL-DEBT.md, the one file
// the plugin writes to a workspace. Shared by src/panel.tsx and src/worker.ts.
import type { LedgerFile, LedgerRow } from './protocol'

/** "2 markers, 1 with no trigger" */
export function countOf(rows: LedgerRow[]): string {
  const noTrigger = rows.filter((row) => row.upgrade === '').length
  return `${rows.length === 1 ? '1 marker' : `${rows.length} markers`}, ${noTrigger} with no trigger`
}

export function rowText(row: LedgerRow): string {
  const upgrade = row.upgrade === '' ? 'no-trigger' : `upgrade: ${row.upgrade}`
  return `ceiling: ${row.ceiling}, ${upgrade}${row.probableFalseHit ? ', probable false hit' : ''}`
}

/** Backslash-escapes the characters that could turn comment text or a path into Markdown markup;
 *  a line break, possible in a path, becomes a space. */
function literal(text: string): string {
  return text.replaceAll(/[\r\n]/g, ' ').replaceAll(/[\\`*_[\]<>#|~&!]/g, '\\$&')
}

/** PONYTAIL-DEBT.md: one list item per row, grouped by file, and the count at the end. */
export function debtMarkdown(files: LedgerFile[]): string {
  const rows = files.flatMap((entry) => entry.rows)
  const groups = files.map((entry) => [
    `## ${literal(entry.file)}`,
    '',
    ...entry.rows.map((row) => `- ${literal(`${entry.file}:${row.line}, ${rowText(row)}`)}`),
    ''
  ])
  const end = rows.length === 0 ? 'No shortcut debt. Clean ledger.' : `${countOf(rows)}.`
  return ['# Shortcut debt', '', ...groups.flat(), literal(end), ''].join('\n')
}
