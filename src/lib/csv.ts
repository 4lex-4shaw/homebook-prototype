/** Quote a CSV cell and neutralize spreadsheet formulas. */
export function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  const escaped = text.replace(/"/g, '""');
  const formula = /^[\t\r]/.test(text) || /^\s*[=+\-@]/.test(text);
  return `"${formula ? `'${escaped}` : escaped}"`;
}

export function csvLine(cells: unknown[]): string {
  return cells.map((cell) => csvCell(cell)).join(',');
}
