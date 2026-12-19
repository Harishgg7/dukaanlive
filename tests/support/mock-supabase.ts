import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";

import type { PGlite } from "@electric-sql/pglite";

// Next.js App Router internals (cookies()) expect globalThis.AsyncLocalStorage
// when invoked outside `next start` / `next dev`.
const globalForAls = globalThis as typeof globalThis & {
  AsyncLocalStorage?: typeof AsyncLocalStorage;
};
if (!globalForAls.AsyncLocalStorage) {
  globalForAls.AsyncLocalStorage = AsyncLocalStorage;
}

export type MockSupabase = {
  url: string;
  publishableKey: string;
  secretKey: string;
  close: () => Promise<void>;
};

function base64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function makeTestJwt(userId: string): string {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({
      sub: userId,
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  return `${header}.${payload}.test-signature`;
}

function decodeJwtSub(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as { sub?: unknown; exp?: unknown };
    if (typeof parsed.sub !== "string" || parsed.sub.length === 0) return null;
    if (typeof parsed.exp === "number" && parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

function parseEqParam(raw: string | null): string | null {
  if (!raw || !raw.startsWith("eq.")) return null;
  return raw.slice(3);
}

async function handleRpc(
  db: PGlite,
  fnName: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  switch (fnName) {
    case "menu_json_v2": {
      const res = await db.query<{ result: unknown }>(
        "select public.menu_json_v2($1::uuid, $2::boolean) as result",
        [body.p_shop_id, Boolean(body.p_include_archived)],
      );
      return res.rows[0]?.result ?? null;
    }
    case "seller_shop_settings_json": {
      const res = await db.query<{ result: unknown }>(
        "select public.seller_shop_settings_json($1::uuid) as result",
        [body.p_shop_id],
      );
      return res.rows[0]?.result ?? null;
    }
    case "checkout_order_v2": {
      const res = await db.query<{ result: unknown }>(
        `select public.checkout_order_v2(
          $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11
        ) as result`,
        [
          body.p_shop_slug,
          body.p_idempotency_key,
          body.p_request_hash,
          JSON.stringify(body.p_items ?? []),
          body.p_buyer_name,
          body.p_flat_number,
          body.p_payment_method,
          body.p_fulfillment_type ?? "delivery",
          body.p_pickup_slot ?? "",
          body.p_buyer_note ?? "",
          body.p_buyer_phone ?? "",
        ],
      );
      return res.rows[0]?.result ?? null;
    }
    case "update_shop_settings": {
      const res = await db.query<{ result: unknown }>(
        "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
        [body.p_shop_slug, body.p_owner_user_id, JSON.stringify(body.p_settings ?? {})],
      );
      return res.rows[0]?.result ?? null;
    }
    case "update_shop_items_catalog": {
      const res = await db.query<{ result: unknown }>(
        "select public.update_shop_items_catalog($1, $2::uuid, $3, $4::jsonb, $5::jsonb) as result",
        [
          body.p_shop_slug,
          body.p_owner_user_id,
          body.p_revision,
          JSON.stringify(body.p_changes ?? []),
          body.p_reorder_ids == null ? null : JSON.stringify(body.p_reorder_ids),
        ],
      );
      return res.rows[0]?.result ?? null;
    }
    case "publish_menu_v2": {
      const res = await db.query<{ result: unknown }>(
        "select public.publish_menu_v2($1, $2::uuid, $3, $4::jsonb, $5::jsonb) as result",
        [
          body.p_shop_slug,
          body.p_owner_user_id,
          body.p_revision,
          JSON.stringify(body.p_changes ?? []),
          body.p_reorder_ids == null ? null : JSON.stringify(body.p_reorder_ids),
        ],
      );
      return res.rows[0]?.result ?? null;
    }
    case "add_shop_item_v2": {
      const res = await db.query<{ result: unknown }>(
        "select public.add_shop_item_v2($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9) as result",
        [
          body.p_shop_slug,
          body.p_owner_user_id,
          body.p_name,
          body.p_description ?? "",
          body.p_price_paise,
          body.p_stock,
          body.p_category ?? "",
          body.p_dietary ?? "veg",
          body.p_image_url ?? "",
        ],
      );
      return res.rows[0]?.result ?? null;
    }
    case "save_menu_template": {
      const res = await db.query<{ result: unknown }>(
        "select public.save_menu_template($1, $2::uuid, $3) as result",
        [body.p_shop_slug, body.p_owner_user_id, body.p_name],
      );
      return res.rows[0]?.result ?? null;
    }
    case "apply_menu_template": {
      const res = await db.query<{ result: unknown }>(
        "select public.apply_menu_template($1, $2::uuid, $3::uuid) as result",
        [body.p_shop_slug, body.p_owner_user_id, body.p_template_id],
      );
      return res.rows[0]?.result ?? null;
    }
    case "delete_menu_template": {
      const res = await db.query<{ result: unknown }>(
        "select public.delete_menu_template($1, $2::uuid, $3::uuid) as result",
        [body.p_shop_slug, body.p_owner_user_id, body.p_template_id],
      );
      return res.rows[0]?.result ?? null;
    }
    case "checkout_order_v3": {
      const res = await db.query<{ result: unknown }>(
        `select public.checkout_order_v3(
          $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12::uuid, $13
        ) as result`,
        [
          body.p_shop_slug,
          body.p_idempotency_key,
          body.p_request_hash,
          JSON.stringify(body.p_items ?? []),
          body.p_buyer_name,
          body.p_flat_number,
          body.p_payment_method,
          body.p_fulfillment_type ?? "delivery",
          body.p_pickup_slot ?? "",
          body.p_buyer_note ?? "",
          body.p_buyer_phone ?? "",
          body.p_loyalty_reward_id ?? null,
          body.p_redeem_points ?? 0,
        ],
      );
      return res.rows[0]?.result ?? null;
    }
    case "add_shop_item_v3": {
      const res = await db.query<{ result: unknown }>(
        "select public.add_shop_item_v3($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10) as result",
        [
          body.p_shop_slug,
          body.p_owner_user_id,
          body.p_name,
          body.p_description ?? "",
          body.p_price_paise,
          body.p_stock,
          body.p_category ?? "",
          body.p_dietary ?? "veg",
          body.p_image_url ?? "",
          body.p_cost_price_paise ?? null,
        ],
      );
      return res.rows[0]?.result ?? null;
    }
    case "update_bi_settings": {
      const res = await db.query<{ result: unknown }>(
        "select public.update_bi_settings($1, $2::uuid, $3::jsonb) as result",
        [body.p_shop_slug, body.p_owner_user_id, JSON.stringify(body.p_settings ?? {})],
      );
      return res.rows[0]?.result ?? null;
    }
    case "confirm_order": {
      const res = await db.query<{ result: unknown }>(
        "select public.confirm_order($1, $2::uuid, $3::uuid) as result",
        [body.p_shop_slug, body.p_owner_user_id, body.p_order_id],
      );
      return res.rows[0]?.result ?? null;
    }
    case "reject_order": {
      const res = await db.query<{ result: unknown }>(
        "select public.reject_order($1, $2::uuid, $3::uuid) as result",
        [body.p_shop_slug, body.p_owner_user_id, body.p_order_id],
      );
      return res.rows[0]?.result ?? null;
    }
    case "set_order_payment_status": {
      const res = await db.query<{ result: unknown }>(
        "select public.set_order_payment_status($1, $2::uuid, $3::uuid, $4) as result",
        [body.p_shop_slug, body.p_owner_user_id, body.p_order_id, body.p_payment_status],
      );
      return res.rows[0]?.result ?? null;
    }
    case "checkout_order_v4": {
      const res = await db.query<{ result: unknown }>(
        `select public.checkout_order_v4(
          $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12::uuid, $13, $14::uuid, $15
        ) as result`,
        [
          body.p_shop_slug,
          body.p_idempotency_key,
          body.p_request_hash,
          JSON.stringify(body.p_items ?? []),
          body.p_buyer_name,
          body.p_flat_number,
          body.p_payment_method,
          body.p_fulfillment_type ?? "delivery",
          body.p_pickup_slot ?? "",
          body.p_buyer_note ?? "",
          body.p_buyer_phone ?? "",
          body.p_loyalty_reward_id ?? null,
          body.p_redeem_points ?? 0,
          body.p_loyalty_capability ?? null,
          body.p_verified_phone ?? null,
        ],
      );
      return res.rows[0]?.result ?? null;
    }
    case "loyalty_status_by_capability": {
      const res = await db.query<{ result: unknown }>(
        "select public.loyalty_status_by_capability($1, $2::uuid, $3) as result",
        [body.p_shop_slug, body.p_capability, body.p_verified_phone ?? null],
      );
      return res.rows[0]?.result ?? null;
    }
    case "advance_order_status": {
      const res = await db.query<{ result: unknown }>(
        "select public.advance_order_status($1, $2::uuid, $3::uuid, $4) as result",
        [body.p_shop_slug, body.p_owner_user_id, body.p_order_id, body.p_target_status],
      );
      return res.rows[0]?.result ?? null;
    }
    default:
      throw new Error(`Unsupported mock RPC: ${fnName}`);
  }
}

/**
 * Starts a local HTTP server emulating Supabase Auth + PostgREST backed by
 * real PGlite, so Next.js API route handlers run end-to-end without mocks on
 * internal modules.
 */
export async function startMockSupabase(db: PGlite): Promise<MockSupabase> {
  const server = createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      raw += chunk;
    });
    req.on("end", () => {
      void (async () => {
        try {
          const url = new URL(req.url ?? "/", "http://127.0.0.1");

          if (req.method === "GET" && url.pathname === "/auth/v1/user") {
            const auth = req.headers.authorization ?? "";
            const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
            const sub = decodeJwtSub(token);
            if (!sub) {
              res.statusCode = 401;
              res.setHeader("content-type", "application/json");
              res.end(JSON.stringify({ error: "invalid_jwt" }));
              return;
            }
            res.statusCode = 200;
            res.setHeader("content-type", "application/json");
            res.end(
              JSON.stringify({
                id: sub,
                aud: "authenticated",
                role: "authenticated",
                email: "seller@example.com",
              }),
            );
            return;
          }

          if (req.method === "GET" && url.pathname === "/rest/v1/shops") {
            const slug = parseEqParam(url.searchParams.get("slug"));
            const ownerId = parseEqParam(url.searchParams.get("owner_user_id"));

            const conditions: string[] = [];
            const params: unknown[] = [];
            if (slug !== null) {
              params.push(slug);
              conditions.push(`slug = $${params.length}`);
            }
            if (ownerId !== null) {
              params.push(ownerId);
              conditions.push(`owner_user_id = $${params.length}::uuid`);
            }

            const whereClause =
              conditions.length > 0 ? `where ${conditions.join(" and ")}` : "";
            const result = await db.query(
              `select id, slug, min_profit_margin_bps, retention_inactive_days, loyalty_enabled, loyalty_points_per_100_inr, loyalty_point_value_paise from public.shops ${whereClause} order by created_at asc`,
              params,
            );
            res.statusCode = 200;
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify(result.rows));
            return;
          }

          if (req.method === "GET" && url.pathname === "/rest/v1/menu_templates") {
            const shopId = parseEqParam(url.searchParams.get("shop_id"));
            const result = await db.query<{
              id: string;
              name: string;
              items_snapshot: unknown;
              created_at: string;
            }>(
              `select id, name, items_snapshot, created_at
               from public.menu_templates
               where shop_id = $1::uuid
               order by created_at desc`,
              [shopId],
            );
            res.statusCode = 200;
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify(result.rows));
            return;
          }

          const ALLOWED_TABLES = new Set([
            "shop_items",
            "shop_expenses",
            "demand_requests",
            "suppliers",
            "supplier_prices",
            "customer_loyalty_accounts",
            "loyalty_rewards",
            "loyalty_transactions",
            "ai_coach_snapshots",
            "orders",
            "order_lines",
          ]);
          const restTablePrefix = "/rest/v1/";
          if (
            url.pathname.startsWith(restTablePrefix) &&
            !url.pathname.startsWith("/rest/v1/rpc/")
          ) {
            const tableName = url.pathname.slice(restTablePrefix.length);
            if (ALLOWED_TABLES.has(tableName)) {
              const wantsObject = (req.headers.accept ?? "").includes(
                "application/vnd.pgrst.object+json",
              );
              const sendRows = (rows: unknown[], status = 200) => {
                if (wantsObject) {
                  if (rows.length === 0) {
                    res.statusCode = 406;
                    res.setHeader("content-type", "application/json");
                    res.end(JSON.stringify({ code: "PGRST116", message: "0 rows" }));
                    return;
                  }
                  res.statusCode = status;
                  res.setHeader("content-type", "application/json");
                  res.end(JSON.stringify(rows[0]));
                  return;
                }
                res.statusCode = status;
                res.setHeader("content-type", "application/json");
                res.end(JSON.stringify(rows));
              };

              const buildWhere = () => {
                const conds: string[] = [];
                const params: unknown[] = [];
                for (const [k, v] of url.searchParams.entries()) {
                  if (k === "select" || k === "order" || k === "limit") continue;
                  if (!/^[a-z0-9_]+$/.test(k)) continue;
                  if (v.startsWith("eq.")) {
                    params.push(v.slice(3));
                    conds.push(`"${k}" = $${params.length}`);
                  } else if (v.startsWith("in.(") && v.endsWith(")")) {
                    const vals = v.slice(4, -1).split(",").filter(Boolean);
                    params.push(vals);
                    conds.push(`"${k}"::text = any($${params.length}::text[])`);
                  }
                }
                return {
                  clause: conds.length > 0 ? `where ${conds.join(" and ")}` : "",
                  params,
                };
              };

              if (req.method === "GET") {
                const { clause, params } = buildWhere();
                const orderParam = url.searchParams.get("order");
                const orderClause = orderParam
                  ? `order by ${orderParam
                      .split(",")
                      .map((part) => {
                        const [col, dir] = part.split(".");
                        if (!col || !/^[a-z0-9_]+$/.test(col)) {
                          throw new Error("Invalid mock order column");
                        }
                        return `"${col}" ${dir === "desc" ? "desc" : "asc"}`;
                      })
                      .join(", ")}`
                  : "";
                const limitParam = Number(url.searchParams.get("limit") ?? "200");
                const limitClause = Number.isFinite(limitParam) && limitParam > 0 ? `limit ${Math.floor(limitParam)}` : "";
                const q = await db.query(
                  `select * from public."${tableName}" ${clause} ${orderClause} ${limitClause}`,
                  params,
                );
                sendRows(q.rows);
                return;
              }

              if (req.method === "POST") {
                const body = raw.length > 0 ? (JSON.parse(raw) as Record<string, unknown>) : {};
                const keys = Object.keys(body).filter((k) => /^[a-z0-9_]+$/.test(k));
                const cols = keys.map((k) => `"${k}"`).join(", ");
                const placeholders = keys.map((_, i) => `$${i + 1}`).join(", ");
                const values = keys.map((k) => body[k]);
                const q = await db.query(
                  `insert into public."${tableName}" (${cols}) values (${placeholders}) returning *`,
                  values,
                );
                sendRows(q.rows, 201);
                return;
              }

              if (req.method === "PATCH") {
                const body = raw.length > 0 ? (JSON.parse(raw) as Record<string, unknown>) : {};
                const { clause, params } = buildWhere();
                const keys = Object.keys(body).filter((k) => /^[a-z0-9_]+$/.test(k));
                const sets = keys.map((k, i) => `"${k}" = $${params.length + i + 1}`).join(", ");
                const values = [...params, ...keys.map((k) => body[k])];
                const q = await db.query(
                  `update public."${tableName}" set ${sets} ${clause} returning *`,
                  values,
                );
                sendRows(q.rows);
                return;
              }

              if (req.method === "DELETE") {
                const { clause, params } = buildWhere();
                const q = await db.query(
                  `delete from public."${tableName}" ${clause} returning *`,
                  params,
                );
                sendRows(q.rows);
                return;
              }
            }
          }

          if (req.method === "POST" && url.pathname.startsWith("/rest/v1/rpc/")) {
            const fnName = url.pathname.slice("/rest/v1/rpc/".length);
            const body =
              raw.length > 0 ? (JSON.parse(raw) as Record<string, unknown>) : {};
            const result = await handleRpc(db, fnName, body);
            res.statusCode = 200;
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify(result));
            return;
          }

          res.statusCode = 404;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ message: "Not found" }));
        } catch (error) {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json");
          res.end(
            JSON.stringify({
              message: error instanceof Error ? error.message : "Internal error",
            }),
          );
        }
      })();
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("mock Supabase server did not bind a port");
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    publishableKey: "sb_publishable_test_key",
    secretKey: "sb_secret_test_key",
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

/**
 * Runs an async route handler inside Next.js's request AsyncLocalStorage so
 * `cookies()` in `src/lib/supabase/server.ts` resolves the seller session cookie.
 */
export async function runWithSellerSession<T>(
  userId: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  const { workAsyncStorage } = await import(
    "next/dist/server/app-render/work-async-storage.external.js"
  );
  const { workUnitAsyncStorage } = await import(
    "next/dist/server/app-render/work-unit-async-storage.external.js"
  );
  const { RequestCookies } = await import(
    "next/dist/server/web/spec-extension/cookies.js"
  );

  const headers = new Headers();
  if (userId) {
    const sessionPayload = {
      access_token: makeTestJwt(userId),
      refresh_token: "test-refresh-token",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user: { id: userId, email: "seller@example.com" },
    };
    const encoded = `base64-${base64Url(JSON.stringify(sessionPayload))}`;
    headers.set("cookie", `sb-127-auth-token=${encoded}`);
  }

  const reqCookies = new RequestCookies(headers);
  const workStore = {
    forceStatic: false,
    route: "/api/test",
  } as Parameters<typeof workAsyncStorage.run>[0];
  const workUnitStore = {
    type: "request",
    cookies: reqCookies,
    mutableCookies: reqCookies,
    userspaceMutableCookies: reqCookies,
    phase: "action",
  } as unknown as Parameters<typeof workUnitAsyncStorage.run>[0];

  return workAsyncStorage.run(workStore, () =>
    workUnitAsyncStorage.run(workUnitStore, fn),
  );
}
