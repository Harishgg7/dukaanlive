/** Quote spreadsheet text and neutralize formula and control prefixes. */
export function csvCell(value: string): string {
  const prefix = value.normalize("NFKC").replace(/^[\s\p{Cf}]+/u, "").charAt(0);
  const text = /^[+\-=@]$/.test(prefix) || /^[\t\r\n]/.test(value)
    ? `'${value}`
    : value;
  return `"${text.replace(/"/g, '""')}"`;
}
