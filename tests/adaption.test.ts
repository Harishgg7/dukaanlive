import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

import { draftProduct, MenuAiUnavailableError, proposeMenu } from "@/lib/adaption";
import type { MenuProposal } from "@/lib/contracts";
import type { ProductDraft } from "@/lib/validation";
import { FIXTURE_MENU, FIXTURE_PROPOSAL } from "@/lib/fixtures";

import { startMockAdaption, type MockProvider } from "./support/mock-adaption";

const ENV_KEYS = [
  "ADAPTION_API_KEY",
  "ADAPTION_MODEL",
  "ADAPTION_API_URL",
  "ADAPTION_TIMEOUT_MS",
  "ADAPTION_EVIDENCE_LOG",
] as const;

const originalEnv = new Map<string, string | undefined>();
const evidencePath = join(process.cwd(), "outputs", "adaption-evidence-test.log");
const evidenceLogName = "adaption-evidence-test.log";

let provider: MockProvider;

const NOTE = "Lemon rice is now 65 rupees and dosa is sold out";
const PRODUCT_NOTE = "Masala dosa 65 rupees, 8 in stock";

function completionResponse(content: string, extra: Record<string, unknown> = {}) {
  return {
    status: 200,
    body: {
      id: "chatcmpl-test-1",
      model: "glm-5.2",
      choices: [{ index: 0, message: { role: "assistant", content } }],
      ...extra,
    },
  };
}

function invalidOutput(proposal: unknown) {
  return completionResponse(JSON.stringify(proposal));
}

async function expectMenuAiError(
  action: () => Promise<unknown>,
  code: string,
): Promise<void> {
  await assert.rejects(action, (error: unknown) => {
    assert.ok(error instanceof MenuAiUnavailableError);
    assert.equal(error.code, code);
    return true;
  });
}

before(async () => {
  for (const key of ENV_KEYS) originalEnv.set(key, process.env[key]);
  provider = await startMockAdaption();
});

after(async () => {
  await provider.close();
  await rm(evidencePath, { force: true });
  for (const key of ENV_KEYS) {
    const value = originalEnv.get(key);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

beforeEach(async () => {
  process.env.ADAPTION_API_KEY = "test-key-not-a-real-credential";
  process.env.ADAPTION_MODEL = "glm-5.2";
  process.env.ADAPTION_API_URL = provider.url;
  delete process.env.ADAPTION_TIMEOUT_MS;
  delete process.env.ADAPTION_EVIDENCE_LOG;
  provider.respondWith(completionResponse(JSON.stringify(FIXTURE_PROPOSAL)));
  await rm(evidencePath, { force: true });
});

describe("Adaption provider adapter", () => {
  it("sends a documented request and returns a validated proposal", async () => {
    const proposal = await proposeMenu({
      shopSlug: "meenas-tiffin",
      menu: FIXTURE_MENU,
      text: NOTE,
    });

    assert.deepEqual<MenuProposal>(proposal, FIXTURE_PROPOSAL);

    const request = provider.requests.at(-1);
    assert.ok(request);
    assert.equal(request.authorization, "Bearer test-key-not-a-real-credential");
    assert.equal(request.contentType, "application/json");

    const body = request.body as {
      model: string;
      response_format: { type: string };
      messages: Array<{ role: string; content: string }>;
    };
    assert.equal(body.model, "glm-5.2");
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.match(body.messages[0]?.content ?? "", /lemon-rice/);
    assert.match(body.messages[0]?.content ?? "", /Current revision: 3/);
    assert.equal(body.messages[1]?.content, NOTE);
  });

  it("accepts a JSON object wrapped in a code fence", async () => {
    provider.respondWith(
      completionResponse(`\`\`\`json\n${JSON.stringify(FIXTURE_PROPOSAL)}\n\`\`\``),
    );
    const proposal = await proposeMenu({
      shopSlug: "meenas-tiffin",
      menu: FIXTURE_MENU,
      text: NOTE,
    });
    assert.deepEqual(proposal, FIXTURE_PROPOSAL);
  });

  it("rejects unknown item ids, stale revisions and loose patches", async () => {
    const cases: unknown[] = [
      { revision: 3, changes: [{ itemId: "biryani", stock: 4 }] },
      { revision: 2, changes: [{ itemId: "dosa", stock: 4 }] },
      { revision: 3, changes: [{ itemId: "dosa", stock: 4, name: "Masala Dosa" }] },
      { revision: 3, changes: [{ itemId: "dosa", pricePaise: 1 }] },
      { revision: 3, changes: [{ itemId: "dosa" }] },
      { revision: 3, changes: [] },
      { revision: 3, changes: [{ itemId: "dosa", soldOut: "yes" }] },
    ];

    for (const output of cases) {
      provider.respondWith(invalidOutput(output));
      await expectMenuAiError(
        () =>
          proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE }),
        "menu_ai_invalid",
      );
    }
  });

  it("rejects malformed or non-JSON content", async () => {
    provider.respondWith(completionResponse("not json at all"));
    await expectMenuAiError(
      () => proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE }),
      "menu_ai_invalid",
    );

    provider.respondWith({ status: 200, rawBody: "{}" });
    await expectMenuAiError(
      () => proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE }),
      "menu_ai_invalid",
    );
  });

  it("reports provider failures and timeouts clearly", async () => {
    provider.respondWith({ status: 500, body: { error: "provider down" } });
    await expectMenuAiError(
      () => proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE }),
      "menu_ai_failed",
    );

    process.env.ADAPTION_TIMEOUT_MS = "50";
    provider.respondWith({ ...completionResponse(JSON.stringify(FIXTURE_PROPOSAL)), delayMs: 400 });
    await expectMenuAiError(
      () => proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE }),
      "menu_ai_timeout",
    );
  });

  it("reports a missing key without calling the provider", async () => {
    delete process.env.ADAPTION_API_KEY;
    const before = provider.requests.length;
    await expectMenuAiError(
      () => proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE }),
      "menu_ai_unconfigured",
    );
    assert.equal(provider.requests.length, before);
  });
});

describe("Adaption evidence log", () => {
  it("records sanitised completion metadata only when opted in", async () => {
    process.env.ADAPTION_EVIDENCE_LOG = evidenceLogName;
    provider.respondWith(
      completionResponse(JSON.stringify(FIXTURE_PROPOSAL), {
        id: "chatcmpl-abc-123 <script>",
        model: "glm-5.2",
      }),
    );

    await proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE });

    const lines = (await readFile(evidencePath, "utf8")).trim().split("\n");
    assert.equal(lines.length, 1);
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;

    assert.equal(entry.provider, "adaption");
    assert.equal(entry.model, "glm-5.2");
    assert.equal(entry.shopSlug, "meenas-tiffin");
    assert.equal(entry.revision, 3);
    assert.equal(entry.changeCount, 2);
    assert.equal(typeof entry.latencyMs, "number");
    assert.equal(typeof entry.completionId, "string");
    assert.doesNotMatch(String(entry.completionId), /[<>\s]/);
    assert.doesNotMatch(JSON.stringify(entry), /Lemon rice is now/);
  });

  it("does not write evidence for a rejected completion", async () => {
    process.env.ADAPTION_EVIDENCE_LOG = evidenceLogName;
    provider.respondWith(invalidOutput({ revision: 3, changes: [{ itemId: "biryani", stock: 1 }] }));

    await expectMenuAiError(
      () => proposeMenu({ shopSlug: "meenas-tiffin", menu: FIXTURE_MENU, text: NOTE }),
      "menu_ai_invalid",
    );

    await assert.rejects(readFile(evidencePath, "utf8"));
  });
});

describe("Adaption product draft", () => {
  it("prompts for exactly one product and returns validated details", async () => {
    provider.respondWith(
      completionResponse(
        JSON.stringify({ name: "Masala dosa", pricePaise: 6500, stock: 8 }),
      ),
    );

    const draft = await draftProduct({ text: PRODUCT_NOTE });

    assert.deepEqual<ProductDraft>(draft, {
      name: "Masala dosa",
      pricePaise: 6500,
      stock: 8,
    });

    const request = provider.requests.at(-1);
    assert.ok(request);
    assert.match(request.authorization ?? "", /^Bearer \S+$/);
    assert.equal(request.contentType, "application/json");

    const body = request.body as {
      model: string;
      response_format: { type: string };
      messages: Array<{ role: string; content: string }>;
    };
    assert.equal(body.model, "glm-5.2");
    assert.deepEqual(body.response_format, { type: "json_object" });

    const system = body.messages[0]?.content ?? "";

    assert.match(system, /exactly one product/i);
    assert.match(system, /"name"/);
    assert.match(system, /"pricePaise"/);
    assert.match(system, /"stock"/);
    assert.match(system, /null/);
    assert.doesNotMatch(system, /Current revision/);
    assert.equal(body.messages[1]?.content, PRODUCT_NOTE);
  });

  it("leaves missing details null instead of inventing them", async () => {
    provider.respondWith(
      completionResponse(
        JSON.stringify({ name: "Samosa", pricePaise: null, stock: null }),
      ),
    );
    assert.deepEqual(await draftProduct({ text: "Add samosa" }), {
      name: "Samosa",
      pricePaise: null,
      stock: null,
    });

    provider.respondWith(
      completionResponse(JSON.stringify({ name: null, pricePaise: null, stock: null })),
    );
    assert.deepEqual(await draftProduct({ text: "something nice" }), {
      name: null,
      pricePaise: null,
      stock: null,
    });
  });

  it("accepts a product draft wrapped in a code fence", async () => {
    provider.respondWith(
      completionResponse(
        `\`\`\`json\n${JSON.stringify({
          name: "Filter coffee",
          pricePaise: 4550,
          stock: 3,
        })}\n\`\`\``,
      ),
    );
    assert.deepEqual(await draftProduct({ text: "Filter coffee 45.50, 3 left" }), {
      name: "Filter coffee",
      pricePaise: 4550,
      stock: 3,
    });
  });

  it("rejects invented fields, wrong types and out-of-bounds values", async () => {
    const cases: unknown[] = [
      { name: "Dosa", pricePaise: 6500, stock: 8, description: "Crispy" },
      { name: "Dosa", pricePaise: 6500, stock: 8, soldOut: false },
      { name: "", pricePaise: 6500, stock: 8 },
      { name: "Dosa", pricePaise: 65, stock: 8 },
      { name: "Dosa", pricePaise: 6500.5, stock: 8 },
      { name: "Dosa", pricePaise: "6500", stock: 8 },
      { name: "Dosa", pricePaise: 6500, stock: -1 },
      { name: "Dosa", pricePaise: 6500, stock: 10001 },
      { name: "x".repeat(81), pricePaise: 6500, stock: 8 },
      [],
      null,
    ];

    for (const output of cases) {
      provider.respondWith(invalidOutput(output));
      await expectMenuAiError(
        () => draftProduct({ text: PRODUCT_NOTE }),
        "menu_ai_invalid",
      );
    }
  });

  it("reports a provider failure and a missing key", async () => {
    provider.respondWith({ status: 500, body: { error: "provider down" } });
    await expectMenuAiError(
      () => draftProduct({ text: PRODUCT_NOTE }),
      "menu_ai_failed",
    );

    delete process.env.ADAPTION_API_KEY;
    const before = provider.requests.length;
    await expectMenuAiError(
      () => draftProduct({ text: PRODUCT_NOTE }),
      "menu_ai_unconfigured",
    );
    assert.equal(provider.requests.length, before);
  });
});
