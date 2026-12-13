import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";

/**
 * Real Postgres (PGlite) with the Supabase roles/auth schema bootstrapped and
 * the production migration applied unchanged. No hosted database is needed.
 */

const ROOT = process.cwd();

export const OWNER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const OTHER_OWNER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const OWNER_EMAIL = "meena@example.com";

export async function createTestDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(
    readFileSync(join(ROOT, "tests", "support", "supabase-bootstrap.sql"), "utf8"),
  );
  const migrationsDir = join(ROOT, "supabase", "migrations");
  const migrations = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const migration of migrations) {
    await db.exec(readFileSync(join(migrationsDir, migration), "utf8"));
  }
  return db;
}

export async function createUser(
  db: PGlite,
  id: string,
  email: string,
): Promise<void> {
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
}

export type SeedItem = {
  id: string;
  name: string;
  description?: string;
  pricePaise: number;
  stock: number;
  soldOut?: boolean;
  position?: number;
};

export type SeedShopOptions = {
  slug: string;
  name?: string;
  phone?: string;
  ownerId: string;
  revision?: number;
  items: SeedItem[];
};

export async function createShop(
  db: PGlite,
  options: SeedShopOptions,
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `insert into public.shops (slug, name, phone, owner_user_id, revision)
     values ($1, $2, $3, $4, $5)
     returning id`,
    [
      options.slug,
      options.name ?? options.slug,
      options.phone ?? "+12025550142",
      options.ownerId,
      options.revision ?? 1,
    ],
  );
  const shopId = result.rows[0]?.id;
  if (!shopId) throw new Error("shop insert returned no id");

  for (const [index, item] of options.items.entries()) {
    await db.query(
      `insert into public.shop_items
         (shop_id, id, name, description, price_paise, stock, sold_out, position)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        shopId,
        item.id,
        item.name,
        item.description ?? "",
        item.pricePaise,
        item.stock,
        item.soldOut ?? false,
        item.position ?? index,
      ],
    );
  }

  return shopId;
}

export async function callFunction<T>(
  db: PGlite,
  sql: string,
  params: unknown[],
): Promise<T> {
  const result = await db.query<{ result: T }>(sql, params);
  const value = result.rows[0]?.result;
  if (value === undefined) throw new Error("function returned no result");
  return value;
}

export type ItemSnapshot = {
  id: string;
  pricePaise: number;
  stock: number;
  soldOut: boolean;
};

export async function readItems(
  db: PGlite,
  shopId: string,
): Promise<ItemSnapshot[]> {
  const result = await db.query<{
    id: string;
    price_paise: number;
    stock: number;
    sold_out: boolean;
  }>(
    `select id, price_paise, stock, sold_out
     from public.shop_items
     where shop_id = $1
     order by id`,
    [shopId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    pricePaise: row.price_paise,
    stock: row.stock,
    soldOut: row.sold_out,
  }));
}

export async function readRevision(db: PGlite, shopId: string): Promise<number> {
  const result = await db.query<{ revision: number }>(
    "select revision from public.shops where id = $1",
    [shopId],
  );
  const revision = result.rows[0]?.revision;
  if (typeof revision !== "number") throw new Error("shop not found");
  return revision;
}

export function orderItemsJson(
  items: Array<{ itemId: string; quantity: number }>,
): string {
  return JSON.stringify(items);
}

export function requestHash(seed: string): string {
  return seed.repeat(64).slice(0, 64);
}
