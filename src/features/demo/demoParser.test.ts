import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseDemoMenuNote } from "./demoParser";
import { DEMO_SCENARIOS, getDemoScenarioCopy } from "./demoScenarios";

describe("demoParser", () => {
  it("parses English, Hinglish and Tanglish price, stock and sold-out phrases", () => {
    const meena = getDemoScenarioCopy("meenas-tiffin").menu;

    const r1 = parseDemoMenuNote("Lemon rice is now 65 rupees", meena);
    assert.deepEqual(r1.changes, [{ itemId: "lemon-rice", pricePaise: 6500 }]);

    const r2 = parseDemoMenuNote("Aaj dosa 70 rupaye aur 12 plate", meena);
    assert.deepEqual(r2.changes, [
      { itemId: "dosa", pricePaise: 7000, stock: 12, soldOut: false },
    ]);

    const r3 = parseDemoMenuNote("Idli sold out", meena);
    assert.deepEqual(r3.changes, [{ itemId: "idli", soldOut: true }]);

    const r4 = parseDemoMenuNote("Dosa 60 roopai, lemon rice 5 left", meena);
    assert.deepEqual(r4.changes, [
      { itemId: "dosa", pricePaise: 6000 },
      { itemId: "lemon-rice", stock: 5, soldOut: false },
    ]);
  });

  it("parses every scenario's built-in voice examples cleanly", () => {
    for (const scenario of DEMO_SCENARIOS) {
      for (const example of scenario.voiceExamples) {
        const result = parseDemoMenuNote(example.text, scenario.menu);
        assert.ok(
          result.changes.length > 0,
          `Expected changes for ${scenario.id}: ${example.text}`,
        );
        assert.deepEqual(
          result.unmatchedClauses,
          [],
          `Unexpected unmatched clause for ${scenario.id}: ${example.text}`,
        );
      }
    }
  });

  it("returns independent deep copies from getDemoScenarioCopy", () => {
    const a = getDemoScenarioCopy("asha-home-bakery");
    const b = getDemoScenarioCopy("asha-home-bakery");
    a.menu.items[0]!.pricePaise = 99900;
    assert.notEqual(b.menu.items[0]!.pricePaise, 99900);
  });
});
