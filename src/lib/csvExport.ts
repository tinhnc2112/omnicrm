// Pure CSV cell encoding. Spreadsheet apps execute cells whose first
// non-space character is =, +, - or @ as formulas, so user-controlled
// text (comment bodies, names, topics) must be neutralised before export.
// A leading apostrophe forces text interpretation in Excel/Sheets.

const FORMULA_START = /^[=+\-@\t\r|%]/;
// Plain signed numbers / phone-like digit runs are data, not formulas:
// "-5", "+84901234567" stay untouched so exports remain readable.
const PLAIN_SIGNED_NUMBER = /^[+-]\d[\d\s.]*$/;

export function csvCell(value: unknown): string {
  let text = String(value ?? "");
  const trimmedStart = text.replace(/^[\s\u00a0]+/, "");
  if (
    trimmedStart &&
    FORMULA_START.test(trimmedStart) &&
    !PLAIN_SIGNED_NUMBER.test(trimmedStart)
  ) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(",");
}
