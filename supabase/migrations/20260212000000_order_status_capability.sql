-- DukaanLive private buyer order-status links.
--
-- Additive only: existing tables, columns, pinned /s/<slug> URLs and every
-- other function from the core and onboarding migrations are left untouched.
--
-- What this adds:
--
--   orders.status_capability   a server-generated random capability (v4 UUID,
--                              122 bits of entropy) that is the ONLY key that
--                              can read a buyer's order status. It is not the
--                              order id: nothing is reachable by order UUID or
--                              by a short id, so an order id cannot be traded
--                              for private order state.
--
--   order_status_by_capability service-only lookup returning the current
--                              status plus a non-identifying reference. It
--                              never returns buyer name, flat, phone, items or
--                              totals, and it is not executable by anon or
--                              authenticated, so there is no public listing and
--                              no way to enumerate orders.
--
-- order_receipt_json gains a `statusCapability` key so checkout (including an
-- idempotent replay of the same request) returns the same status link. Every
-- existing key is unchanged, so current consumers keep working.

-- ---------------------------------------------------------------------------
-- 1. Capability column: unique, server-generated, backfilled.
-- ---------------------------------------------------------------------------

alter table public.orders add column if not exists status_capability uuid;

-- Backfill every order that predates this migration with its own random value.
update public.orders
set status_capability = gen_random_uuid()
where status_capability is null;

alter table public.orders
  alter column status_capability set default gen_random_uuid();

alter table public.orders
  alter column status_capability set not null;

create unique index if not exists orders_status_capability_key
  on public.orders (status_capability);

-- The column is reached through the service_role table grant only. Re-stating
-- the revoke keeps the closed default even if a grant was added by hand.
revoke all on table public.orders from public, anon, authenticated;
grant all on table public.orders to service_role;

-- ---------------------------------------------------------------------------
-- 2. Receipt projection: add the capability, keep every existing key.
-- ---------------------------------------------------------------------------

create or replace function public.order_receipt_json(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'orderId', o.id,
    'totalPaise', o.total_paise,
    'statusCapability', o.status_capability,
    'lines', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'itemId', l.item_id,
          'name', l.name,
          'quantity', l.quantity,
          'unitPricePaise', l.unit_price_paise
        )
        order by l.item_id
      )
      from public.order_lines l
      where l.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.id = p_order_id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Service-only status lookup.
--
-- * The capability is the only accepted key. An unknown or malformed
--   capability returns null, which the page renders as "link not valid"
--   without revealing whether any order exists.
-- * Only status, a short reference and the shop's public name are returned.
--   Buyer name, flat number, items, totals and the order UUID are never part
--   of the payload.
-- ---------------------------------------------------------------------------

create or replace function public.order_status_by_capability(p_capability uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'status', o.status,
    -- Derived from the order id only as a human cross-reference for the shop
    -- counter; it can never be used to look an order up.
    'reference', upper(substr(replace(o.id::text, '-', ''), 1, 8)),
    'shopName', s.name,
    'createdAt', to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  )
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where p_capability is not null
    and o.status_capability = p_capability;
$$;

-- ---------------------------------------------------------------------------
-- 4. Function grants: service_role only, exactly like the core functions.
-- ---------------------------------------------------------------------------

revoke all on function public.order_status_by_capability(uuid) from public, anon, authenticated;
revoke all on function public.order_receipt_json(uuid) from public, anon, authenticated;

grant execute on function public.order_status_by_capability(uuid) to service_role;
grant execute on function public.order_receipt_json(uuid) to service_role;
