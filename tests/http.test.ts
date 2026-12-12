import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";

import { isSameOrigin, readJsonBody } from "@/lib/http";

const ORIGINAL_SITE_URL = process.env.NEXT_PUBLIC_SITE_URL;

afterEach(() => {
  if (ORIGINAL_SITE_URL === undefined) {
    delete process.env.NEXT_PUBLIC_SITE_URL;
  } else {
    process.env.NEXT_PUBLIC_SITE_URL = ORIGINAL_SITE_URL;
  }
});

after(() => {
  if (ORIGINAL_SITE_URL === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
});

function requestWithOrigin(url: string, origin?: string): Request {
  const headers = new Headers();
  if (origin) headers.set("origin", origin);
  return new Request(url, { method: "POST", headers });
}

describe("same-origin seller write check", () => {
  it("accepts the request origin and rejects missing or foreign origins", () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;

    assert.equal(
      isSameOrigin(requestWithOrigin("http://localhost:3000/api/seller/x/publish", "http://localhost:3000")),
      true,
    );
    assert.equal(
      isSameOrigin(requestWithOrigin("http://localhost:3000/api/seller/x/publish")),
      false,
    );
    assert.equal(
      isSameOrigin(requestWithOrigin("http://localhost:3000/api/seller/x/publish", "https://evil.example")),
      false,
    );
    assert.equal(
      isSameOrigin(requestWithOrigin("http://localhost:3000/api/seller/x/publish", "not a url")),
      false,
    );
  });

  it("accepts the configured site origin and proxy-forwarded host", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://dukaanlive.example";

    assert.equal(
      isSameOrigin(
        requestWithOrigin("http://internal:3000/api/seller/x/publish", "https://dukaanlive.example"),
      ),
      true,
    );

    delete process.env.NEXT_PUBLIC_SITE_URL;
    const proxied = new Request("http://internal:3000/api/seller/x/publish", {
      method: "POST",
      headers: {
        origin: "https://shop.example",
        "x-forwarded-host": "shop.example",
        "x-forwarded-proto": "https",
      },
    });
    assert.equal(isSameOrigin(proxied), true);
  });
});

describe("bounded JSON body", () => {
  it("parses application/json bodies", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Dosa sold out" }),
    });
    const result = await readJsonBody(request);
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.value, { text: "Dosa sold out" });
  });

  it("rejects wrong content types and invalid JSON", async () => {
    const textPlain = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hello",
    });
    const wrongType = await readJsonBody(textPlain);
    assert.equal(wrongType.ok, false);
    if (!wrongType.ok) assert.equal(wrongType.response.status, 400);

    const broken = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    const invalid = await readJsonBody(broken);
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.equal(invalid.response.status, 400);
      assert.deepEqual(await invalid.response.json(), { error: "invalid_json" });
    }
  });

  it("enforces the size limit before and after reading", async () => {
    const large = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(200) }),
    });
    const tooLarge = await readJsonBody(large, 50);
    assert.equal(tooLarge.ok, false);
    if (!tooLarge.ok) {
      assert.deepEqual(await tooLarge.response.json(), { error: "body_too_large" });
    }

    // A declared Content-Length over the limit is refused before reading.
    const declared = {
      headers: new Headers({
        "content-type": "application/json",
        "content-length": "9999",
      }),
      text: async () => "{}",
    } as unknown as Request;
    const rejected = await readJsonBody(declared, 50);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) {
      assert.deepEqual(await rejected.response.json(), { error: "body_too_large" });
    }
  });
});
