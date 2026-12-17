/** Quote spreadsheet text and neutralize formula and control prefixes. */
export function csvCell(value: string): string {
  const prefix = value
    .normalize("NFKC")
    .replace(/^[\x00-\x1F\x7F-\x9F\s\p{Cf}]+/u, "")
    .charAt(0);
  const text =
    /^[+\-=@]$/.test(prefix) || /^[\x00-\x1F\x7F-\x9F]/.test(value)
      ? `'${value}`
      : value;
  return `"${text.replace(/"/g, '""')}"`;
}
