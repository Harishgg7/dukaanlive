-- DukaanLive semi-finals upgrades (additive migration).
--
-- Backwards-compatible with 20260210000000_core.sql and
-- 20260211000000_seller_onboarding.sql:
--   * Existing columns, constraints, signatures and return shapes of core RPCs
--     remain intact.
--   * Adds shop settings (UPI VPA, open/pause, order hours), rich catalog item
--     metadata (category, dietary, image_url, archived), daily menu templates,
--     fulfillment/pickup checkout fields, and service-role-only v2/catalog RPCs.

-- ---------------------------------------------------------------------------
-- 1. Additive table columns & constraints
-- ---------------------------------------------------------------------------

alter table public.shops
  add column if not exists upi_id text,
  add column if not exists is_open boolean not null default true,
  add column if not exists paused_reason text not null default '',
  add column if not exists order_hours text not null default '';

alter table public.shops
  add constraint shops_upi_id_check
    check (
      upi_id is null
      or (
        upi_id ~ '^[a-zA-Z0-9._-]+@[a-zA-Z]{2,64}$'
        and char_length(split_part(upi_id, '@', 1)) between 2 and 256
      )
    ),
  add constraint shops_paused_reason_check
    check (char_length(paused_reason) <= 160),
  add constraint shops_order_hours_check
    check (char_length(order_hours) <= 120);

alter table public.shop_items
  add column if not exists category text not null default '',
  add column if not exists dietary text not null default 'veg',
  add column if not exists image_url text not null default '',
  add column if not exists archived boolean not null default false;

alter table public.shop_items
  add constraint shop_items_category_check
    check (char_length(category) <= 40),
  add constraint shop_items_dietary_check
    check (dietary in ('veg', 'egg', 'non_veg')),
  add constraint shop_items_image_url_check
    check (
      image_url = ''
      or (
        char_length(image_url) <= 2048
        and image_url ~ '^https://[^[:space:]]+$'
      )
      or (
        char_length(image_url) <= 256000
        and image_url ~ '^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$'
      )
    );

alter table public.orders
  add column if not exists fulfillment_type text not null default 'delivery',
  add column if not exists pickup_slot text not null default '',
  add column if not exists buyer_note text not null default '',
  add column if not exists buyer_phone text not null default '';

alter table public.orders
  add constraint orders_fulfillment_type_check
    check (fulfillment_type in ('delivery', 'pickup')),
  add constraint orders_pickup_slot_check
    check (char_length(pickup_slot) <= 40),
  add constraint orders_buyer_note_check
    check (char_length(buyer_note) <= 200),
  add constraint orders_buyer_phone_check
    check (buyer_phone = '' or buyer_phone ~ '^\+[1-9][0-9]{7,14}$');

-- ---------------------------------------------------------------------------
-- 2. Daily menu templates table (locked down identically to core tables)
-- ---------------------------------------------------------------------------

create table if not exists public.menu_templates (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  items_snapshot jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists menu_templates_shop_created_idx
  on public.menu_templates (shop_id, created_at desc);

alter table public.menu_templates enable row level security;

revoke all on table public.menu_templates from public, anon, authenticated;
grant all on table public.menu_templates to service_role;

-- ---------------------------------------------------------------------------
-- 3. JSON projections
-- ---------------------------------------------------------------------------

-- Keep core menu_json(uuid) backwards-compatible while hiding archived items.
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
      where i.shop_id = s.id and not i.archived
    ), '[]'::jsonb)
  )
  from public.shops s
  where s.id = p_shop_id;
$$;

-- Extended public/seller menu projection (never leaks phone or upi_id).
create or replace function public.menu_json_v2(
  p_shop_id uuid,
  p_include_archived boolean default false
)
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
    'isOpen', s.is_open,
    'pausedReason', s.paused_reason,
    'orderHours', s.order_hours,
    'categories', coalesce((
      select jsonb_agg(cat.category order by cat.first_pos, cat.category)
      from (
        select i.category, min(i.position) as first_pos
        from public.shop_items i
        where i.shop_id = s.id
          and not i.archived
          and char_length(btrim(i.category)) > 0
        group by i.category
      ) as cat
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'name', i.name,
          'description', i.description,
          'pricePaise', i.price_paise,
          'stock', i.stock,
          'soldOut', i.sold_out,
          'category', i.category,
          'dietary', i.dietary,
          'imageUrl', i.image_url,
          'archived', i.archived,
          'position', i.position
        )
        order by i.position, i.id
      )
      from public.shop_items i
      where i.shop_id = s.id
        and (p_include_archived or not i.archived)
    ), '[]'::jsonb)
  )
  from public.shops s
  where s.id = p_shop_id;
$$;

create or replace function public.seller_shop_settings_json(p_shop_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'name', s.name,
    'phone', s.phone,
    'upiId', s.upi_id,
    'isOpen', s.is_open,
    'pausedReason', s.paused_reason,
    'orderHours', s.order_hours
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
  select jsonb_strip_nulls(
    jsonb_build_object(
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
      ), '[]'::jsonb),
      'fulfillmentType', o.fulfillment_type,
      'pickupSlot', o.pickup_slot,
      'buyerNote', o.buyer_note,
      'upiId', case
        when o.payment_method = 'upi' and s.upi_id is not null then s.upi_id
        else null
      end
    )
  )
  from public.orders o
  join public.shops s on s.id = o.shop_id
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
    'createdAt', to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'fulfillmentType', o.fulfillment_type,
    'pickupSlot', o.pickup_slot,
    'buyerNote', o.buyer_note,
    'buyerPhone', o.buyer_phone
  )
  from public.orders o
  where o.id = p_order_id;
$$;

-- ---------------------------------------------------------------------------
-- 4. Checkout v2 + backwards-compatible checkout_order wrapper
-- ---------------------------------------------------------------------------

create or replace function public.checkout_order_v2(
  p_shop_slug text,
  p_idempotency_key uuid,
  p_request_hash text,
  p_items jsonb,
  p_buyer_name text,
  p_flat_number text,
  p_payment_method text,
  p_fulfillment_type text default 'delivery',
  p_pickup_slot text default '',
  p_buyer_note text default '',
  p_buyer_phone text default ''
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
  v_fulfillment text := coalesce(nullif(btrim(p_fulfillment_type), ''), 'delivery');
  v_pickup_slot text := btrim(coalesce(p_pickup_slot, ''));
  v_buyer_note text := btrim(coalesce(p_buyer_note, ''));
  v_buyer_phone text := btrim(coalesce(p_buyer_phone, ''));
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
  if v_fulfillment not in ('delivery', 'pickup') then
    return jsonb_build_object('error', 'validation');
  end if;
  if char_length(v_pickup_slot) > 40 or char_length(v_buyer_note) > 200 then
    return jsonb_build_object('error', 'validation');
  end if;
  if v_buyer_phone <> '' and v_buyer_phone !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('error', 'validation');
  end if;

  v_line_count := jsonb_array_length(p_items);
  if v_line_count < 1 or v_line_count > 10 then
    return jsonb_build_object('error', 'validation');
  end if;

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
        'shopUpiId', v_shop.upi_id,
        'order', public.order_receipt_json(v_existing.id)
      );
    end if;
    return jsonb_build_object('error', 'idempotency_conflict');
  end if;

  if not v_shop.is_open then
    return jsonb_build_object(
      'error', 'shop_paused',
      'pausedReason', v_shop.paused_reason
    );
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

    if not found or v_item.archived then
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
    total_paise,
    fulfillment_type,
    pickup_slot,
    buyer_note,
    buyer_phone
  )
  values (
    v_shop.id,
    p_idempotency_key,
    p_request_hash,
    btrim(p_buyer_name),
    btrim(p_flat_number),
    p_payment_method,
    v_total,
    v_fulfillment,
    v_pickup_slot,
    v_buyer_note,
    v_buyer_phone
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
    'shopUpiId', v_shop.upi_id,
    'order', public.order_receipt_json(v_order_id)
  );
end;
$$;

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
language sql
security definer
set search_path = public, pg_temp
as $$
  select public.checkout_order_v2(
    p_shop_slug,
    p_idempotency_key,
    p_request_hash,
    p_items,
    p_buyer_name,
    p_flat_number,
    p_payment_method,
    'delivery',
    '',
    '',
    ''
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Extended add_shop_item_v2 (core add_shop_item signature stays intact)
-- ---------------------------------------------------------------------------

create or replace function public.add_shop_item_v2(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_name text,
  p_description text,
  p_price_paise integer,
  p_stock integer,
  p_category text default '',
  p_dietary text default 'veg',
  p_image_url text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_base text;
  v_item_id text;
  v_attempt integer := 0;
  v_position integer;
  v_category text := btrim(coalesce(p_category, ''));
  v_dietary text := coalesce(nullif(btrim(p_dietary), ''), 'veg');
  v_image_url text := btrim(coalesce(p_image_url, ''));
begin
  if p_shop_slug is null or p_owner_user_id is null then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_shop_slug !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$' then
    return jsonb_build_object('error', 'validation', 'field', 'slug');
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    return jsonb_build_object('error', 'validation', 'field', 'name');
  end if;
  if p_description is not null and char_length(p_description) > 280 then
    return jsonb_build_object('error', 'validation', 'field', 'description');
  end if;
  if p_price_paise is null or p_price_paise < 100 or p_price_paise > 1000000 then
    return jsonb_build_object('error', 'validation', 'field', 'pricePaise');
  end if;
  if p_stock is null or p_stock < 0 or p_stock > 10000 then
    return jsonb_build_object('error', 'validation', 'field', 'stock');
  end if;
  if char_length(v_category) > 40 then
    return jsonb_build_object('error', 'validation', 'field', 'category');
  end if;
  if v_dietary not in ('veg', 'egg', 'non_veg') then
    return jsonb_build_object('error', 'validation', 'field', 'dietary');
  end if;
  if v_image_url <> '' and not (
    (char_length(v_image_url) <= 2048 and v_image_url ~ '^https://[^[:space:]]+$')
    or (char_length(v_image_url) <= 256000 and v_image_url ~ '^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$')
  ) then
    return jsonb_build_object('error', 'validation', 'field', 'imageUrl');
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('dukaanlive:shop:' || p_shop_slug, 0)
  );

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  v_base := lower(btrim(p_name));
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
  v_base := btrim(v_base, '-');
  v_base := left(v_base, 30);
  v_base := btrim(v_base, '-');
  if v_base = '' then
    v_base := 'item';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_item_id := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    exit when not exists (
      select 1 from public.shop_items
      where shop_id = v_shop.id and id = v_item_id
    );
    if v_attempt >= 8 then
      return jsonb_build_object('error', 'item_id_failed');
    end if;
  end loop;

  select coalesce(max(position) + 1, 0) into v_position
  from public.shop_items
  where shop_id = v_shop.id;

  insert into public.shop_items (
    shop_id,
    id,
    name,
    description,
    price_paise,
    stock,
    sold_out,
    position,
    category,
    dietary,
    image_url
  )
  values (
    v_shop.id,
    v_item_id,
    btrim(p_name),
    coalesce(btrim(p_description), ''),
    p_price_paise,
    p_stock,
    p_stock = 0,
    v_position,
    v_category,
    v_dietary,
    v_image_url
  );

  update public.shops
  set revision = revision + 1, updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object(
    'itemId', v_item_id,
    'menu', public.menu_json_v2(v_shop.id, true)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Seller shop settings RPC
-- ---------------------------------------------------------------------------

create or replace function public.update_shop_settings(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_settings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_name text;
  v_phone text;
  v_upi_id text;
  v_has_upi boolean := false;
  v_is_open boolean;
  v_paused_reason text;
  v_order_hours text;
  v_fields integer := 0;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    return jsonb_build_object('error', 'validation');
  end if;

  if exists (
    select 1
    from jsonb_object_keys(p_settings) as k(key)
    where k.key not in ('name', 'phone', 'upiId', 'isOpen', 'pausedReason', 'orderHours')
  ) then
    return jsonb_build_object('error', 'unknown_field');
  end if;

  if p_settings ? 'name' then
    if jsonb_typeof(p_settings -> 'name') <> 'string' then
      return jsonb_build_object('error', 'name_invalid');
    end if;
    v_name := btrim(p_settings ->> 'name');
    if char_length(v_name) not between 1 and 80 then
      return jsonb_build_object('error', 'name_invalid');
    end if;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'phone' then
    if jsonb_typeof(p_settings -> 'phone') <> 'string' then
      return jsonb_build_object('error', 'phone_invalid');
    end if;
    v_phone := regexp_replace(btrim(p_settings ->> 'phone'), '[\s().-]', '', 'g');
    if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
      return jsonb_build_object('error', 'phone_invalid');
    end if;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'upiId' then
    v_has_upi := true;
    if jsonb_typeof(p_settings -> 'upiId') = 'null' then
      v_upi_id := null;
    elsif jsonb_typeof(p_settings -> 'upiId') = 'string' then
      v_upi_id := nullif(btrim(p_settings ->> 'upiId'), '');
      if v_upi_id is not null and (
        v_upi_id !~ '^[a-zA-Z0-9._-]+@[a-zA-Z]{2,64}$'
        or char_length(split_part(v_upi_id, '@', 1)) not between 2 and 256
      ) then
        return jsonb_build_object('error', 'upi_id_invalid');
      end if;
    else
      return jsonb_build_object('error', 'upi_id_invalid');
    end if;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'isOpen' then
    if jsonb_typeof(p_settings -> 'isOpen') <> 'boolean' then
      return jsonb_build_object('error', 'is_open_invalid');
    end if;
    v_is_open := (p_settings ->> 'isOpen')::boolean;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'pausedReason' then
    if jsonb_typeof(p_settings -> 'pausedReason') <> 'string' then
      return jsonb_build_object('error', 'paused_reason_invalid');
    end if;
    v_paused_reason := btrim(p_settings ->> 'pausedReason');
    if char_length(v_paused_reason) > 160 then
      return jsonb_build_object('error', 'paused_reason_invalid');
    end if;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'orderHours' then
    if jsonb_typeof(p_settings -> 'orderHours') <> 'string' then
      return jsonb_build_object('error', 'order_hours_invalid');
    end if;
    v_order_hours := btrim(p_settings ->> 'orderHours');
    if char_length(v_order_hours) > 120 then
      return jsonb_build_object('error', 'order_hours_invalid');
    end if;
    v_fields := v_fields + 1;
  end if;

  if v_fields = 0 then
    return jsonb_build_object('error', 'settings_empty');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  update public.shops
  set name = coalesce(v_name, name),
      phone = coalesce(v_phone, phone),
      upi_id = case when v_has_upi then v_upi_id else upi_id end,
      is_open = coalesce(v_is_open, is_open),
      paused_reason = coalesce(v_paused_reason, paused_reason),
      order_hours = coalesce(v_order_hours, order_hours),
      revision = revision + 1,
      updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object(
    'settings', public.seller_shop_settings_json(v_shop.id),
    'menu', public.menu_json_v2(v_shop.id, true)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Full catalog updates (rename, description, category, dietary, image,
--    reorder positions, archive) + publish_menu_v2
-- ---------------------------------------------------------------------------

create or replace function public.update_shop_items_catalog(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_revision integer,
  p_changes jsonb,
  p_reorder_ids jsonb default null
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
  v_int integer;
  v_seen text[] := '{}';
  v_reorder_seen text[] := '{}';
  v_count integer;
  v_reorder_count integer := 0;
  v_idx integer := 0;
  v_rid text;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_revision is null or p_revision < 1 then
    return jsonb_build_object('error', 'validation');
  end if;

  if p_changes is null or jsonb_typeof(p_changes) <> 'array' then
    return jsonb_build_object('error', 'validation');
  end if;

  v_count := jsonb_array_length(p_changes);
  if v_count > 50 then
    return jsonb_build_object('error', 'validation');
  end if;

  if p_reorder_ids is not null then
    if jsonb_typeof(p_reorder_ids) <> 'array' then
      return jsonb_build_object('error', 'validation');
    end if;
    v_reorder_count := jsonb_array_length(p_reorder_ids);
    if v_reorder_count > 50 then
      return jsonb_build_object('error', 'validation');
    end if;
  end if;

  if v_count = 0 and v_reorder_count = 0 then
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

  -- Pass 1: validate every catalog change
  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    if jsonb_typeof(v_change) <> 'object' then
      return jsonb_build_object('error', 'validation');
    end if;

    if exists (
      select 1
      from jsonb_object_keys(v_change) as k(key)
      where k.key not in (
        'itemId', 'name', 'description', 'pricePaise', 'stock', 'soldOut',
        'category', 'dietary', 'imageUrl', 'archived', 'position'
      )
    ) then
      return jsonb_build_object('error', 'unknown_field');
    end if;

    v_item_id := v_change ->> 'itemId';
    if v_item_id is null or v_item_id !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$' then
      return jsonb_build_object('error', 'validation');
    end if;

    if v_item_id = any (v_seen) then
      return jsonb_build_object('error', 'duplicate_item');
    end if;
    v_seen := v_seen || v_item_id;

    if not exists (
      select 1
      from jsonb_object_keys(v_change) as k(key)
      where k.key <> 'itemId'
    ) then
      return jsonb_build_object('error', 'empty_change');
    end if;

    if v_change ? 'name' then
      if jsonb_typeof(v_change -> 'name') <> 'string'
        or char_length(btrim(v_change ->> 'name')) not between 1 and 80 then
        return jsonb_build_object('error', 'name_invalid');
      end if;
    end if;

    if v_change ? 'description' then
      if jsonb_typeof(v_change -> 'description') <> 'string'
        or char_length(btrim(v_change ->> 'description')) > 280 then
        return jsonb_build_object('error', 'description_invalid');
      end if;
    end if;

    if v_change ? 'pricePaise' then
      if jsonb_typeof(v_change -> 'pricePaise') <> 'number' then
        return jsonb_build_object('error', 'price_invalid');
      end if;
      v_value_text := v_change ->> 'pricePaise';
      if v_value_text !~ '^[0-9]{1,7}$' then
        return jsonb_build_object('error', 'price_invalid');
      end if;
      v_int := v_value_text::integer;
      if v_int < 100 or v_int > 1000000 then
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
      v_int := v_value_text::integer;
      if v_int < 0 or v_int > 10000 then
        return jsonb_build_object('error', 'stock_invalid');
      end if;
    end if;

    if v_change ? 'soldOut' and jsonb_typeof(v_change -> 'soldOut') <> 'boolean' then
      return jsonb_build_object('error', 'sold_out_invalid');
    end if;

    if v_change ? 'category' then
      if jsonb_typeof(v_change -> 'category') <> 'string'
        or char_length(btrim(v_change ->> 'category')) > 40 then
        return jsonb_build_object('error', 'category_invalid');
      end if;
    end if;

    if v_change ? 'dietary' then
      if jsonb_typeof(v_change -> 'dietary') <> 'string'
        or (v_change ->> 'dietary') not in ('veg', 'egg', 'non_veg') then
        return jsonb_build_object('error', 'dietary_invalid');
      end if;
    end if;

    if v_change ? 'imageUrl' then
      if jsonb_typeof(v_change -> 'imageUrl') <> 'string' then
        return jsonb_build_object('error', 'image_url_invalid');
      end if;
      v_value_text := btrim(v_change ->> 'imageUrl');
      if v_value_text <> '' and not (
        (char_length(v_value_text) <= 2048 and v_value_text ~ '^https://[^[:space:]]+$')
        or (char_length(v_value_text) <= 256000 and v_value_text ~ '^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$')
      ) then
        return jsonb_build_object('error', 'image_url_invalid');
      end if;
    end if;

    if v_change ? 'archived' and jsonb_typeof(v_change -> 'archived') <> 'boolean' then
      return jsonb_build_object('error', 'archived_invalid');
    end if;

    if v_change ? 'position' then
      if jsonb_typeof(v_change -> 'position') <> 'number' then
        return jsonb_build_object('error', 'position_invalid');
      end if;
      v_value_text := v_change ->> 'position';
      if v_value_text !~ '^[0-9]{1,5}$' or v_value_text::integer > 10000 then
        return jsonb_build_object('error', 'position_invalid');
      end if;
    end if;

    select * into v_item
    from public.shop_items
    where shop_id = v_shop.id and id = v_item_id;

    if not found then
      return jsonb_build_object('error', 'unknown_item', 'itemId', v_item_id);
    end if;
  end loop;

  -- Validate reorderIds if present
  if v_reorder_count > 0 then
    for v_rid in select value from jsonb_array_elements_text(p_reorder_ids)
    loop
      if v_rid is null or v_rid !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$' then
        return jsonb_build_object('error', 'validation');
      end if;
      if v_rid = any (v_reorder_seen) then
        return jsonb_build_object('error', 'duplicate_item');
      end if;
      v_reorder_seen := v_reorder_seen || v_rid;

      if not exists (
        select 1 from public.shop_items where shop_id = v_shop.id and id = v_rid
      ) then
        return jsonb_build_object('error', 'unknown_item', 'itemId', v_rid);
      end if;
    end loop;
  end if;

  -- Pass 2: apply item patches
  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    v_item_id := v_change ->> 'itemId';
    update public.shop_items
    set name = case when v_change ? 'name' then btrim(v_change ->> 'name') else name end,
        description = case when v_change ? 'description' then btrim(v_change ->> 'description') else description end,
        price_paise = case when v_change ? 'pricePaise' then (v_change ->> 'pricePaise')::integer else price_paise end,
        stock = case when v_change ? 'stock' then (v_change ->> 'stock')::integer else stock end,
        sold_out = case when v_change ? 'soldOut' then (v_change ->> 'soldOut')::boolean else sold_out end,
        category = case when v_change ? 'category' then btrim(v_change ->> 'category') else category end,
        dietary = case when v_change ? 'dietary' then (v_change ->> 'dietary') else dietary end,
        image_url = case when v_change ? 'imageUrl' then btrim(v_change ->> 'imageUrl') else image_url end,
        archived = case when v_change ? 'archived' then (v_change ->> 'archived')::boolean else archived end,
        position = case when v_change ? 'position' then (v_change ->> 'position')::integer else position end,
        updated_at = now()
    where shop_id = v_shop.id and id = v_item_id;
  end loop;

  -- Pass 3: apply reorder positions if present
  if v_reorder_count > 0 then
    v_idx := 0;
    for v_rid in select value from jsonb_array_elements_text(p_reorder_ids)
    loop
      update public.shop_items
      set position = v_idx, updated_at = now()
      where shop_id = v_shop.id and id = v_rid;
      v_idx := v_idx + 1;
    end loop;
  end if;

  update public.shops
  set revision = revision + 1, updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object('menu', public.menu_json_v2(v_shop.id, true));
end;
$$;

create or replace function public.publish_menu_v2(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_revision integer,
  p_changes jsonb,
  p_reorder_ids jsonb default null
)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select public.update_shop_items_catalog(
    p_shop_slug,
    p_owner_user_id,
    p_revision,
    p_changes,
    p_reorder_ids
  );
$$;

-- ---------------------------------------------------------------------------
-- 8. Daily Menu Templates RPCs
-- ---------------------------------------------------------------------------

create or replace function public.save_menu_template(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_count integer;
  v_snapshot jsonb;
  v_template public.menu_templates%rowtype;
begin
  if p_shop_slug is null or p_owner_user_id is null or char_length(v_name) not between 1 and 60 then
    return jsonb_build_object('error', 'validation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select count(*)::integer into v_count
  from public.menu_templates
  where shop_id = v_shop.id;

  if v_count >= 20 then
    return jsonb_build_object('error', 'too_many_templates');
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'itemId', i.id,
      'name', i.name,
      'pricePaise', i.price_paise,
      'stock', i.stock,
      'soldOut', i.sold_out,
      'category', i.category,
      'dietary', i.dietary
    )
    order by i.position, i.id
  ), '[]'::jsonb)
  into v_snapshot
  from public.shop_items i
  where i.shop_id = v_shop.id and not i.archived;

  insert into public.menu_templates (shop_id, name, items_snapshot)
  values (v_shop.id, v_name, v_snapshot)
  returning * into v_template;

  return jsonb_build_object(
    'template', jsonb_build_object(
      'id', v_template.id,
      'name', v_template.name,
      'itemsSnapshot', v_template.items_snapshot,
      'createdAt', to_char(v_template.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    )
  );
end;
$$;

create or replace function public.apply_menu_template(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_template_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_template public.menu_templates%rowtype;
  v_entry jsonb;
  v_applied integer := 0;
  v_rows integer;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_template_id is null then
    return jsonb_build_object('error', 'validation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select * into v_template
  from public.menu_templates
  where id = p_template_id and shop_id = v_shop.id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  for v_entry in select value from jsonb_array_elements(v_template.items_snapshot)
  loop
    update public.shop_items
    set price_paise = (v_entry ->> 'pricePaise')::integer,
        stock = (v_entry ->> 'stock')::integer,
        sold_out = (v_entry ->> 'soldOut')::boolean,
        updated_at = now()
    where shop_id = v_shop.id
      and id = (v_entry ->> 'itemId')
      and (v_entry ->> 'pricePaise') ~ '^[0-9]{1,7}$'
      and (v_entry ->> 'pricePaise')::integer between 100 and 1000000
      and (v_entry ->> 'stock') ~ '^[0-9]{1,5}$'
      and (v_entry ->> 'stock')::integer between 0 and 10000;

    get diagnostics v_rows = row_count;
    v_applied := v_applied + v_rows;
  end loop;

  update public.shops
  set revision = revision + 1, updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object(
    'menu', public.menu_json_v2(v_shop.id, true),
    'appliedCount', v_applied
  );
end;
$$;

create or replace function public.delete_menu_template(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_template_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_deleted integer;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_template_id is null then
    return jsonb_build_object('error', 'validation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || p_shop_slug, 0));

  select * into v_shop
  from public.shops
  where slug = p_shop_slug and owner_user_id = p_owner_user_id;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  delete from public.menu_templates
  where id = p_template_id and shop_id = v_shop.id;

  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    return jsonb_build_object('error', 'not_found');
  end if;

  return jsonb_build_object('deleted', true, 'templateId', p_template_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Function grants: service_role only
-- ---------------------------------------------------------------------------

revoke all on function public.menu_json_v2(uuid, boolean) from public, anon, authenticated;
revoke all on function public.seller_shop_settings_json(uuid) from public, anon, authenticated;
revoke all on function public.checkout_order_v2(text, uuid, text, jsonb, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.add_shop_item_v2(text, uuid, text, text, integer, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.update_shop_settings(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.update_shop_items_catalog(text, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.publish_menu_v2(text, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_menu_template(text, uuid, text) from public, anon, authenticated;
revoke all on function public.apply_menu_template(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_menu_template(text, uuid, uuid) from public, anon, authenticated;

grant execute on function public.menu_json_v2(uuid, boolean) to service_role;
grant execute on function public.seller_shop_settings_json(uuid) to service_role;
grant execute on function public.checkout_order_v2(text, uuid, text, jsonb, text, text, text, text, text, text, text) to service_role;
grant execute on function public.add_shop_item_v2(text, uuid, text, text, integer, integer, text, text, text) to service_role;
grant execute on function public.update_shop_settings(text, uuid, jsonb) to service_role;
grant execute on function public.update_shop_items_catalog(text, uuid, integer, jsonb, jsonb) to service_role;
grant execute on function public.publish_menu_v2(text, uuid, integer, jsonb, jsonb) to service_role;
grant execute on function public.save_menu_template(text, uuid, text) to service_role;
grant execute on function public.apply_menu_template(text, uuid, uuid) to service_role;
grant execute on function public.delete_menu_template(text, uuid, uuid) to service_role;

-- Payment instructions are separate from the status snapshot and are available
-- only to the holder of a confirmed, unpaid UPI order's private capability.
create or replace function public.order_upi_payment_by_capability(p_capability uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object('upiId', s.upi_id, 'amountPaise', o.total_paise)
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where o.status_capability = p_capability
    and o.status = 'confirmed'
    and o.payment_method = 'upi'
    and o.payment_status = 'unpaid'
    and nullif(s.upi_id, '') is not null;
$$;

revoke all on function public.order_upi_payment_by_capability(uuid) from public, anon, authenticated;
grant execute on function public.order_upi_payment_by_capability(uuid) to service_role;
