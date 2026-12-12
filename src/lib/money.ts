/** Client-safe money formatting. All amounts are integer paise. */
export function formatPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const sign = safe < 0 ? "-" : "";
  const absolute = Math.abs(safe);
  const rupees = Math.floor(absolute / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = String(absolute % 100).padStart(2, "0");
  return `${sign}₹${rupees}.${fraction}`;
}
