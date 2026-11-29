/**
 * @fileoverview Minimal CSV writer used for template downloads and import error
 * reports. Escapes quotes/commas/newlines and neutralises spreadsheet formula
 * injection (cells starting with = + - @ are prefixed with an apostrophe).
 * @module common/utils/csv
 */

/**
 * Converts one value into a safe CSV cell.
 *
 * @param value - Any value; null/undefined become an empty cell
 */
function toCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Builds a CSV string.
 *
 * @param headers - Column names, in order
 * @param rows - Rows as arrays of values aligned with `headers`
 * @returns CSV text with `\n` line endings and a trailing newline
 *
 * @example
 * ```ts
 * toCsv(['name', 'reason'], [['Ada', 'Missing class']]);
 * ```
 */
export function toCsv(headers: string[], rows: unknown[][]): string {
  return (
    [headers, ...rows].map((r) => r.map(toCell).join(',')).join('\n') + '\n'
  );
}
