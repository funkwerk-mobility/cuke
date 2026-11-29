import type { TableCell } from '@cucumber/messages';

/** The raw and decoded text of a Gherkin table cell, with decoded offsets
 * mapped back to UTF-16 offsets in the source line. */
export function tableCellSource(line: string, cell: TableCell): {
  raw: string;
  value: string;
  column: number;
  positions: number[];
} {
  const start = (cell.location.column ?? 1) - 1;
  let end = start;
  let value = '';
  const positions: number[] = [];
  while (end < line.length && line[end] !== '|') {
    const offset = end - start;
    let character = line[end++];
    if (character === '\\' && end < line.length && ['\\', '|', 'n'].includes(line[end])) {
      character = line[end++] === 'n' ? '\n' : line[end - 1];
    }
    positions.push(offset);
    value += character;
  }
  return { raw: line.slice(start, end), value: value.trimEnd(), column: start + 1, positions };
}
