-- DukaanLive core schema.
--
-- Applied through Supabase SQL migrations and, unchanged, by the PGlite test
-- bootstrap (which first creates the Supabase `auth` schema and roles).
--
-- Money is always integer paise. Item ids are unique per shop, so two shops can
-- both sell `lemon-rice` without colliding.
--
-- Access model:
--   * RLS is enabled on every table, with no policies: anon/authenticated get
--     nothing at all. Private order data is never exposed through PostgREST.
--   * Table and function grants are revoked from PUBLIC/anon/authenticated and
--     granted only to service_role. The Next.js server uses a service client
--     after verifying the seller's Supabase session, and ownership is checked
--     again inside each mutating function.
--   * All mutations run in one transaction under a single per-shop advisory
--     lock, which keeps revision, stock and idempotency serialised.

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.shop_items (
  shop_id uuid not null references public.shops (id) on delete cascade,
  id text not null check (id ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 280),
  price_paise integer not null check (price_paise between 100 and 1000000),
  stock integer not null check (stock between 0 and 10000),
  sold_out boolean not null default false,
  position integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (shop_id, id)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  idempotency_key uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  buyer_name text not null check (char_length(btrim(buyer_name)) between 1 and 60),
  flat_number text not null check (char_length(btrim(flat_number)) between 1 and 20),
  payment_method text not null check (payment_method in ('upi', 'cod')),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  total_paise integer not null check (total_paise >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, idempotency_key)
);

create table public.order_lines (
  order_id uuid not null references public.orders (id) on delete cascade,
  item_id text not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  quantity integer not null check (quantity between 1 and 10),
  unit_price_paise integer not null check (unit_price_paise between 0 and 1000000),
  primary key (order_id, item_id)
);

create index orders_shop_created_idx on public.orders (shop_id, created_at desc);
create index order_lines_order_idx on public.order_lines (order_id);
create index shop_items_shop_position_idx on public.shop_items (shop_id, position);

alter table public.shops enable row level security;
alter table public.shop_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;

-- Defense in depth: even a future policy mistake cannot leak through the
-- public API roles. The server path uses service_role only.
revoke all on table public.shops from public, anon, authenticated;
revoke all on table public.shop_items from public, anon, authenticated;
revoke all on table public.orders from public, anon, authenticated;
revoke all on table public.order_lines from public, anon, authenticated;

grant all on table public.shops to service_role;
grant all on table public.shop_items to service_role;
grant all on table public.orders to service_role;
grant all on table public.order_lines to service_role;

-- ---------------------------------------------------------------------------
-- JSON projections (camelCase, matching src/lib/contracts.ts)
-- ---------------------------------------------------------------------------

create or replace function public.menu_json(p_shop_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'slug', s.slug,
    'name', s.name,
    'revision', s.revision,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'name', i.name,
          'description', i.description,
          'pricePaise', i.price_paise,
          'stock', i.stock,
          'soldOut', i.sold_out
        )
        order by i.position, i.id
      )
      from public.shop_items i
      where i.shop_id = s.id
    ), '[]'::jsonb)
  )
  from public.shops s
  where s.id = p_shop_id;
$$;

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

create or replace function public.seller_order_json(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'orderId', o.id,
    'totalPaise', o.total_paise,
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
    ), '[]'::jsonb),
    'status', o.status,
    'paymentMethod', o.payment_method,
    'paymentStatus', o.payment_status,
    'buyerName', o.buyer_name,
    'flatNumber', o.flat_number,
    'createdAt', to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  )
  from public.orders o
  where o.id = p_order_id;
$$;

-- ---------------------------------------------------------------------------
-- Checkout: validate, price from stored rows, insert a pending order.
-- Stock moves only on confirmation, so a pending order never oversells.
-- ---------------------------------------------------------------------------

create or replace function public.checkout_order(
  p_shop_slug text,
  p_idempotency_key uuid,
  p_request_hash text,
  p_items jsonb,
  p_buyer_name text,
  p_flat_number text,
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_existing public.orders%rowtype;
  v_order_id uuid;
  v_item public.shop_items%rowtype;
  v_line record;
  v_item_id text;
  v_quantity integer;
  v_total integer := 0;
  v_total_quantity integer := 0;
  v_lines jsonb := '[]'::jsonb;
  v_line_count integer;
  v_seen text[] := '{}';
begin
  if p_shop_slug is null or p_shop_slug !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$' then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_idempotency_key is null then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_buyer_name is null or char_length(btrim(p_buyer_name)) not between 1 and 60 then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_flat_number is null or char_length(btrim(p_flat_number)) not between 1 and 20 then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_payment_method is null or p_payment_method not in ('upi', 'cod') then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('error', 'validation');
  end if;

  v_line_count := jsonb_array_length(p_items);
  if v_line_count < 1 or v_line_count > 10 then
    return jsonb_build_object('error', 'validation');
  end if;

  -- One lock per shop serialises checkout, publish and confirmation.
  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop from public.shops where slug = p_shop_slug;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select * into v_existing
  from public.orders
  where shop_id = v_shop.id and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_hash = p_request_hash then
      return jsonb_build_object(
        'replayed', true,
        'shopName', v_shop.name,
        'shopPhone', v_shop.phone,
        'order', public.order_receipt_json(v_existing.id)
      );
    end if;
    -- Same key, different request: never silently reuse the first order.
    return jsonb_build_object('error', 'idempotency_conflict');
  end if;

  for v_line in
    select
      e.value ->> 'itemId' as item_id,
      case
        when jsonb_typeof(e.value -> 'quantity') = 'number'
          and (e.value ->> 'quantity') ~ '^[0-9]{1,2}$'
        then (e.value ->> 'quantity')::integer
        else null
      end as quantity
    from jsonb_array_elements(p_items) as e(value)
  loop
    v_item_id := v_line.item_id;
    v_quantity := v_line.quantity;

    if v_item_id is null
      or v_item_id !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'
      or v_quantity is null
      or v_quantity < 1
      or v_quantity > 10
    then
      return jsonb_build_object('error', 'validation');
    end if;

    if v_item_id = any (v_seen) then
      return jsonb_build_object('error', 'validation');
    end if;
    v_seen := v_seen || v_item_id;

    select * into v_item
    from public.shop_items
    where shop_id = v_shop.id and id = v_item_id;

    if not found then
      return jsonb_build_object('error', 'unknown_item', 'itemId', v_item_id);
    end if;

    if v_item.sold_out or v_item.stock < v_quantity then
      return jsonb_build_object('error', 'insufficient_stock', 'itemId', v_item.id);
    end if;

    v_total := v_total + (v_item.price_paise * v_quantity);
    v_total_quantity := v_total_quantity + v_quantity;
    v_lines := v_lines || jsonb_build_object(
      'itemId', v_item.id,
      'name', v_item.name,
      'quantity', v_quantity,
      'unitPricePaise', v_item.price_paise
    );
  end loop;

  if v_total_quantity > 20 then
    return jsonb_build_object('error', 'validation');
  end if;

  insert into public.orders (
    shop_id,
    idempotency_key,
    request_hash,
    buyer_name,
    flat_number,
    payment_method,
    total_paise
  )
  values (
    v_shop.id,
    p_idempotency_key,
    p_request_hash,
    btrim(p_buyer_name),
    btrim(p_flat_number),
    p_payment_method,
    v_total
  )
  returning id into v_order_id;

  insert into public.order_lines (order_id, item_id, name, quantity, unit_price_paise)
  select
    v_order_id,
    line ->> 'itemId',
    line ->> 'name',
    (line ->> 'quantity')::integer,
    (line ->> 'unitPricePaise')::integer
  from jsonb_array_elements(v_lines) as line;

  return jsonb_build_object(
    'replayed', false,
    'shopName', v_shop.name,
    'shopPhone', v_shop.phone,
    'order', public.order_receipt_json(v_order_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Seller order actions. Confirm is the only path that moves stock, and it
-- re-checks availability under the shop lock so nothing oversells.
-- ---------------------------------------------------------------------------

create or replace function public.confirm_order(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_order public.orders%rowtype;
  v_item public.shop_items%rowtype;
  v_line record;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_order_id is null then
    return jsonb_build_object('error', 'validation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id and shop_id = v_shop.id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  -- A retried confirm must never decrement stock a second time.
  if v_order.status = 'confirmed' then
    return jsonb_build_object(
      'order', public.seller_order_json(v_order.id),
      'changed', false
    );
  end if;

  if v_order.status = 'rejected' then
    return jsonb_build_object('error', 'invalid_state');
  end if;

  -- Validate every line before writing anything.
  for v_line in
    select * from public.order_lines where order_id = v_order.id order by item_id
  loop
    select * into v_item
    from public.shop_items
    where shop_id = v_shop.id and id = v_line.item_id
    for update;

    if not found then
      return jsonb_build_object('error', 'insufficient_stock', 'itemId', v_line.item_id);
    end if;

    if v_item.sold_out or v_item.stock < v_line.quantity then
      return jsonb_build_object('error', 'insufficient_stock', 'itemId', v_item.id);
    end if;
  end loop;

  for v_line in
    select * from public.order_lines where order_id = v_order.id order by item_id
  loop
    update public.shop_items
    set stock = stock - v_line.quantity,
        sold_out = (stock - v_line.quantity = 0),
        updated_at = now()
    where shop_id = v_shop.id and id = v_line.item_id;
  end loop;

  update public.orders
  set status = 'confirmed', updated_at = now()
  where id = v_order.id;

  -- Confirmed stock changes are a new public menu revision.
  update public.shops
  set revision = revision + 1, updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object(
    'order', public.seller_order_json(v_order.id),
    'changed', true
  );
end;
$$;

create or replace function public.reject_order(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_order public.orders%rowtype;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_order_id is null then
    return jsonb_build_object('error', 'validation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id and shop_id = v_shop.id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if v_order.status = 'rejected' then
    return jsonb_build_object(
      'order', public.seller_order_json(v_order.id),
      'changed', false
    );
  end if;

  if v_order.status = 'confirmed' then
    return jsonb_build_object('error', 'invalid_state');
  end if;

  -- Rejecting never moves stock and never bumps the menu revision.
  update public.orders
  set status = 'rejected', updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'order', public.seller_order_json(v_order.id),
    'changed', true
  );
end;
$$;

create or replace function public.set_order_payment_status(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_order_id uuid,
  p_payment_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_order public.orders%rowtype;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_order_id is null then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_payment_status is null or p_payment_status not in ('paid', 'unpaid') then
    return jsonb_build_object('error', 'validation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id and shop_id = v_shop.id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if v_order.status = 'rejected' then
    return jsonb_build_object('error', 'invalid_state');
  end if;

  update public.orders
  set payment_status = p_payment_status, updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'order', public.seller_order_json(v_order.id),
    'changed', v_order.payment_status is distinct from p_payment_status
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Publish: apply a reviewed proposal atomically against one revision.
-- Unchanged fields stay untouched; unknown ids and out-of-bounds values are
-- rejected before anything is written.
-- ---------------------------------------------------------------------------

create or replace function public.publish_menu(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_revision integer,
  p_changes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_item public.shop_items%rowtype;
  v_change jsonb;
  v_item_id text;
  v_value_text text;
  v_price integer;
  v_stock integer;
  v_seen text[] := '{}';
  v_count integer;
begin
  if p_shop_slug is null
    or p_owner_user_id is null
    or p_revision is null
    or p_revision < 1
  then
    return jsonb_build_object('error', 'validation');
  end if;

  if p_changes is null or jsonb_typeof(p_changes) <> 'array' then
    return jsonb_build_object('error', 'validation');
  end if;

  v_count := jsonb_array_length(p_changes);
  if v_count < 1 or v_count > 20 then
    return jsonb_build_object('error', 'validation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if p_revision <> v_shop.revision then
    return jsonb_build_object(
      'error', 'stale_revision',
      'revision', v_shop.revision
    );
  end if;

  -- Pass 1: validate everything so a bad change cannot leave a partial write.
  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    if jsonb_typeof(v_change) <> 'object' then
      return jsonb_build_object('error', 'validation');
    end if;

    if exists (
      select 1
      from jsonb_object_keys(v_change) as k(key)
      where k.key not in ('itemId', 'pricePaise', 'stock', 'soldOut')
    ) then
      return jsonb_build_object('error', 'unknown_field');
    end if;

    v_item_id := v_change ->> 'itemId';
    if v_item_id is null
      or v_item_id !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'
    then
      return jsonb_build_object('error', 'validation');
    end if;

    if v_item_id = any (v_seen) then
      return jsonb_build_object('error', 'duplicate_item');
    end if;
    v_seen := v_seen || v_item_id;

    if not (v_change ? 'pricePaise')
      and not (v_change ? 'stock')
      and not (v_change ? 'soldOut')
    then
      return jsonb_build_object('error', 'empty_change');
    end if;

    if v_change ? 'pricePaise' then
      if jsonb_typeof(v_change -> 'pricePaise') <> 'number' then
        return jsonb_build_object('error', 'price_invalid');
      end if;
      v_value_text := v_change ->> 'pricePaise';
      if v_value_text !~ '^[0-9]{1,7}$' then
        return jsonb_build_object('error', 'price_invalid');
      end if;
      v_price := v_value_text::integer;
      if v_price < 100 or v_price > 1000000 then
        return jsonb_build_object('error', 'price_invalid');
      end if;
    end if;

    if v_change ? 'stock' then
      if jsonb_typeof(v_change -> 'stock') <> 'number' then
        return jsonb_build_object('error', 'stock_invalid');
      end if;
      v_value_text := v_change ->> 'stock';
      if v_value_text !~ '^[0-9]{1,5}$' then
        return jsonb_build_object('error', 'stock_invalid');
      end if;
      v_stock := v_value_text::integer;
      if v_stock < 0 or v_stock > 10000 then
        return jsonb_build_object('error', 'stock_invalid');
      end if;
    end if;

    if v_change ? 'soldOut' then
      if jsonb_typeof(v_change -> 'soldOut') <> 'boolean' then
        return jsonb_build_object('error', 'sold_out_invalid');
      end if;
    end if;

    select * into v_item
    from public.shop_items
    where shop_id = v_shop.id and id = v_item_id;

    if not found then
      return jsonb_build_object('error', 'unknown_item', 'itemId', v_item_id);
    end if;
  end loop;

  -- Pass 2: apply only the fields present in each patch.
  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    v_item_id := v_change ->> 'itemId';

    update public.shop_items
    set price_paise = case
          when v_change ? 'pricePaise' then (v_change ->> 'pricePaise')::integer
          else price_paise
        end,
        stock = case
          when v_change ? 'stock' then (v_change ->> 'stock')::integer
          else stock
        end,
        sold_out = case
          when v_change ? 'soldOut' then (v_change ->> 'soldOut')::boolean
          else sold_out
        end,
        updated_at = now()
    where shop_id = v_shop.id and id = v_item_id;
  end loop;

  update public.shops
  set revision = revision + 1, updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object('menu', public.menu_json(v_shop.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Function grants: service_role only. Nothing is executable by anon,
-- authenticated or PUBLIC, so the RPC surface is unreachable from browsers.
-- ---------------------------------------------------------------------------

revoke all on function public.menu_json(uuid) from public, anon, authenticated;
revoke all on function public.order_receipt_json(uuid) from public, anon, authenticated;
revoke all on function public.seller_order_json(uuid) from public, anon, authenticated;
revoke all on function public.checkout_order(text, uuid, text, jsonb, text, text, text) from public, anon, authenticated;
revoke all on function public.confirm_order(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reject_order(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_order_payment_status(text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.publish_menu(text, uuid, integer, jsonb) from public, anon, authenticated;

grant execute on function public.menu_json(uuid) to service_role;
grant execute on function public.order_receipt_json(uuid) to service_role;
grant execute on function public.seller_order_json(uuid) to service_role;
grant execute on function public.checkout_order(text, uuid, text, jsonb, text, text, text) to service_role;
grant execute on function public.confirm_order(text, uuid, uuid) to service_role;
grant execute on function public.reject_order(text, uuid, uuid) to service_role;
grant execute on function public.set_order_payment_status(text, uuid, uuid, text) to service_role;
grant execute on function public.publish_menu(text, uuid, integer, jsonb) to service_role;
