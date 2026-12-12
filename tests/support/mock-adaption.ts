import { createServer } from "node:http";

/**
 * A local HTTP server that imitates the Adaption chat-completions endpoint.
 * Tests point ADAPTION_API_URL at it, so the real provider adapter is exercised
 * over HTTP without any credentials or network access.
 */

export type MockProviderResponse = {
  status?: number;
  body?: unknown;
  rawBody?: string;
  delayMs?: number;
};

export type CapturedRequest = {
  authorization: string | null;
  contentType: string | null;
  body: unknown;
};

export type MockProvider = {
  url: string;
  requests: CapturedRequest[];
  respondWith: (response: MockProviderResponse) => void;
  close: () => Promise<void>;
};

export async function startMockAdaption(): Promise<MockProvider> {
  let next: MockProviderResponse = { status: 200, body: {} };
  const requests: CapturedRequest[] = [];

  const server = createServer((request, response) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      raw += chunk;
    });
    request.on("end", () => {
      let parsed: unknown = null;
      try {
        parsed = raw.length > 0 ? (JSON.parse(raw) as unknown) : null;
      } catch {
        parsed = raw;
      }

      requests.push({
        authorization: request.headers.authorization ?? null,
        contentType: request.headers["content-type"] ?? null,
        body: parsed,
      });

      const current = next;
      const send = () => {
        response.statusCode = current.status ?? 200;
        response.setHeader("content-type", "application/json");
        response.end(current.rawBody ?? JSON.stringify(current.body ?? {}));
      };

      if (current.delayMs) {
        setTimeout(send, current.delayMs);
      } else {
        send();
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("mock Adaption provider did not bind a port");
  }

  return {
    url: `http://127.0.0.1:${address.port}/api/v1/chat/completions`,
    requests,
    respondWith: (response) => {
      next = response;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
