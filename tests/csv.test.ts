import assert from "node:assert/strict";
import { test } from "node:test";

import { csvCell } from "@/features/seller-dashboard/csv";

test("CSV preserves ordinary text and neutralizes formula-like or control prefixes", () => {
  assert.equal(csvCell('Buyer "One", Flat 12'), '"Buyer ""One"", Flat 12"');
  assert.equal(csvCell(""), '""');
  for (const text of [
    "+91 55501",
    "-12",
    "@note",
    "  =text",
    "＝text",
    "\nNote",
    "\uFEFF@note",
    "\x01=CMD('calc')",
  ]) {
    assert.equal(csvCell(text), `"'${text}"`);
  }
});
