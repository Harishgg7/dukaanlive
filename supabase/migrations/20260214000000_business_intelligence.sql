-- DukaanLive Business Intelligence & Loyalty migration (additive).
--
-- Backwards-compatible with 20260210000000_core.sql,
-- 20260211000000_seller_onboarding.sql, 20260212000000_order_status_capability.sql,
-- and 20260213000000_semifinals_upgrades.sql:
--   * All existing columns, constraints, signatures, and return shapes remain intact.
--   * Adds item cost prices (never invented), configurable BI settings,
--     operating expenses, customer demand requests, supplier price comparisons +
--     history, customer loyalty accounts/rewards/transactions, AI coach
--     snapshots, and service-role-only RPCs.

-- ---------------------------------------------------------------------------
-- 1. Additive columns on existing tables
-- ---------------------------------------------------------------------------

alter table public.shops
  add column if not exists min_profit_margin_bps integer not null default 1500,
  add column if not exists retention_inactive_days integer not null default 14,
  add column if not exists loyalty_enabled boolean not null default true,
  add column if not exists loyalty_points_per_100_inr integer not null default 5,
  add column if not exists loyalty_point_value_paise integer not null default 100;

alter table public.shops
  add constraint shops_min_profit_margin_bps_check
    check (min_profit_margin_bps between 0 and 9000),
  add constraint shops_retention_inactive_days_check
    check (retention_inactive_days between 1 and 365),
  add constraint shops_loyalty_points_per_100_inr_check
    check (loyalty_points_per_100_inr between 0 and 100),
  add constraint shops_loyalty_point_value_paise_check
    check (loyalty_point_value_paise between 10 and 10000);

alter table public.shop_items
  add column if not exists cost_price_paise integer,
  add column if not exists min_margin_bps integer,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists last_restocked_at timestamptz;

alter table public.shop_items
  add constraint shop_items_cost_price_paise_check
    check (cost_price_paise is null or cost_price_paise between 0 and 1000000),
  add constraint shop_items_min_margin_bps_check
    check (min_margin_bps is null or min_margin_bps between 0 and 9000);

alter table public.orders
  add column if not exists customer_key text not null default '',
  add column if not exists loyalty_points_redeemed integer not null default 0,
  add column if not exists loyalty_discount_paise integer not null default 0,
  add column if not exists loyalty_points_earned integer not null default 0,
  add column if not exists loyalty_reward_id uuid,
  add column if not exists loyalty_awarded_at timestamptz,
  add column if not exists loyalty_refunded_at timestamptz,
  add column if not exists loyalty_unrecovered_points integer not null default 0;

alter table public.orders
  add constraint orders_customer_key_check
    check (char_length(customer_key) <= 120),
  add constraint orders_loyalty_points_redeemed_check
    check (loyalty_points_redeemed >= 0),
  add constraint orders_loyalty_discount_paise_check
    check (loyalty_discount_paise >= 0),
  add constraint orders_loyalty_points_earned_check
    check (loyalty_points_earned >= 0),
  add constraint orders_loyalty_unrecovered_points_check
    check (loyalty_unrecovered_points >= 0);

alter table public.order_lines
  add column if not exists unit_cost_paise integer;

alter table public.order_lines
  add constraint order_lines_unit_cost_paise_check
    check (unit_cost_paise is null or unit_cost_paise between 0 and 1000000);

-- Backfill customer_key on existing orders cleanly.
update public.orders
set customer_key = case
  when btrim(buyer_phone) <> '' then btrim(buyer_phone)
  else 'name:' || lower(btrim(buyer_name)) || '|flat:' || lower(btrim(flat_number))
end
where customer_key = '';

create index if not exists orders_shop_customer_created_idx
  on public.orders (shop_id, customer_key, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. New Business Intelligence tables (RLS closed to public, service_role only)
-- ---------------------------------------------------------------------------

create table if not exists public.shop_expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  category text not null default 'General' check (char_length(btrim(category)) between 1 and 40),
  amount_paise integer not null check (amount_paise between 1 and 10000000),
  incurred_on date not null default current_date,
  notes text not null default '' check (char_length(notes) <= 240),
  created_at timestamptz not null default now()
);

create index if not exists shop_expenses_shop_date_idx
  on public.shop_expenses (shop_id, incurred_on desc, created_at desc);

create table if not exists public.demand_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  item_name text not null check (char_length(btrim(item_name)) between 1 and 80),
  normalized_name text not null check (char_length(btrim(normalized_name)) between 1 and 80),
  buyer_note text not null default '' check (char_length(buyer_note) <= 200),
  buyer_phone text not null default '' check (buyer_phone = '' or buyer_phone ~ '^\+[1-9][0-9]{7,14}$'),
  status text not null default 'open' check (status in ('open', 'stocked', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists demand_requests_shop_norm_idx
  on public.demand_requests (shop_id, normalized_name, status, created_at desc);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  phone text not null default '' check (phone = '' or phone ~ '^\+[1-9][0-9]{7,14}$'),
  notes text not null default '' check (char_length(notes) <= 200),
  created_at timestamptz not null default now()
);

create unique index if not exists suppliers_shop_lower_name_key
  on public.suppliers (shop_id, lower(btrim(name)));

create table if not exists public.supplier_prices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  item_id text check (item_id is null or item_id ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  product_name text not null check (char_length(btrim(product_name)) between 1 and 80),
  normalized_product text not null check (char_length(btrim(normalized_product)) between 1 and 80),
  unit_price_paise integer not null check (unit_price_paise between 1 and 10000000),
  unit_label text not null default 'unit' check (char_length(btrim(unit_label)) between 1 and 24),
  notes text not null default '' check (char_length(notes) <= 160),
  recorded_at timestamptz not null default now()
);

create index if not exists supplier_prices_shop_product_idx
  on public.supplier_prices (shop_id, normalized_product, recorded_at desc);

create table if not exists public.customer_loyalty_accounts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  customer_phone text not null check (customer_phone ~ '^\+[1-9][0-9]{7,14}$'),
  buyer_name text not null default '' check (char_length(buyer_name) <= 60),
  flat_number text not null default '' check (char_length(flat_number) <= 20),
  points_balance integer not null default 0 check (points_balance >= 0),
  lifetime_earned integer not null default 0 check (lifetime_earned >= 0),
  lifetime_redeemed integer not null default 0 check (lifetime_redeemed >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, customer_phone)
);

create table if not exists public.loyalty_rewards (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 200),
  points_cost integer not null check (points_cost between 1 and 100000),
  discount_paise integer not null check (discount_paise between 100 and 100000),
  min_order_paise integer not null default 0 check (min_order_paise between 0 and 1000000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists loyalty_rewards_shop_idx
  on public.loyalty_rewards (shop_id, active, points_cost);

create table if not exists public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  account_id uuid not null references public.customer_loyalty_accounts (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  delta_points integer not null check (delta_points <> 0),
  reason text not null check (char_length(btrim(reason)) between 1 and 120),
  created_at timestamptz not null default now()
);

create index if not exists loyalty_transactions_shop_created_idx
  on public.loyalty_transactions (shop_id, created_at desc);

create index if not exists loyalty_transactions_account_idx
  on public.loyalty_transactions (account_id, created_at desc);

create table if not exists public.ai_coach_snapshots (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  source text not null check (source in ('adaption_ai', 'rule_based')),
  ai_unavailable_reason text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.ai_coach_snapshots
  add column if not exists ai_unavailable_reason text;

create index if not exists ai_coach_snapshots_shop_created_idx
  on public.ai_coach_snapshots (shop_id, created_at desc);

-- Lock down every new table identically to core tables.
alter table public.shop_expenses enable row level security;
alter table public.demand_requests enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_prices enable row level security;
alter table public.customer_loyalty_accounts enable row level security;
alter table public.loyalty_rewards enable row level security;
alter table public.loyalty_transactions enable row level security;
alter table public.ai_coach_snapshots enable row level security;

revoke all on table public.shop_expenses from public, anon, authenticated;
revoke all on table public.demand_requests from public, anon, authenticated;
revoke all on table public.suppliers from public, anon, authenticated;
revoke all on table public.supplier_prices from public, anon, authenticated;
revoke all on table public.customer_loyalty_accounts from public, anon, authenticated;
revoke all on table public.loyalty_rewards from public, anon, authenticated;
revoke all on table public.loyalty_transactions from public, anon, authenticated;
revoke all on table public.ai_coach_snapshots from public, anon, authenticated;

grant all on table public.shop_expenses to service_role;
grant all on table public.demand_requests to service_role;
grant all on table public.suppliers to service_role;
grant all on table public.supplier_prices to service_role;
grant all on table public.customer_loyalty_accounts to service_role;
grant all on table public.loyalty_rewards to service_role;
grant all on table public.loyalty_transactions to service_role;
grant all on table public.ai_coach_snapshots to service_role;

-- ---------------------------------------------------------------------------
-- 3. Updated JSON projections (public menu stays leak-free)
-- ---------------------------------------------------------------------------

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
        jsonb_strip_nulls(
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
            'position', i.position,
            'costPricePaise', case when p_include_archived then i.cost_price_paise else null end,
            'minMarginBps', case when p_include_archived then i.min_margin_bps else null end,
            'createdAt', case
              when p_include_archived
                then to_char(i.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              else null
            end,
            'lastRestockedAt', case
              when p_include_archived and i.last_restocked_at is not null
                then to_char(i.last_restocked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              else null
            end
          )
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

create or replace function public.seller_bi_settings_json(p_shop_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'minProfitMarginBps', s.min_profit_margin_bps,
    'retentionInactiveDays', s.retention_inactive_days,
    'loyaltyEnabled', s.loyalty_enabled,
    'loyaltyPointsPer100Inr', s.loyalty_points_per_100_inr,
    'loyaltyPointValuePaise', s.loyalty_point_value_paise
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
      'loyaltyPointsRedeemed', case when o.loyalty_points_redeemed > 0 then o.loyalty_points_redeemed else null end,
      'loyaltyDiscountPaise', case when o.loyalty_discount_paise > 0 then o.loyalty_discount_paise else null end
    )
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
  select jsonb_strip_nulls(
    jsonb_build_object(
      'orderId', o.id,
      'totalPaise', o.total_paise,
      'lines', coalesce((
        select jsonb_agg(
          jsonb_strip_nulls(
            jsonb_build_object(
              'itemId', l.item_id,
              'name', l.name,
              'quantity', l.quantity,
              'unitPricePaise', l.unit_price_paise,
              'unitCostPaise', l.unit_cost_paise
            )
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
      'buyerPhone', o.buyer_phone,
      'loyaltyPointsRedeemed', case when o.loyalty_points_redeemed > 0 then o.loyalty_points_redeemed else null end,
      'loyaltyDiscountPaise', case when o.loyalty_discount_paise > 0 then o.loyalty_discount_paise else null end,
      'loyaltyPointsEarned', case when o.loyalty_points_earned > 0 then o.loyalty_points_earned else null end
    )
  )
  from public.orders o
  where o.id = p_order_id;
$$;

-- ---------------------------------------------------------------------------
-- 4. Loyalty earning helper & integration into confirm_order / payment status
-- ---------------------------------------------------------------------------

create or replace function public.sync_order_loyalty_award(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_shop public.shops%rowtype;
  v_account public.customer_loyalty_accounts%rowtype;
  v_base_earned integer;
  v_target_earned integer;
  v_award integer;
  v_short_ref text;
  v_balance integer;
  v_deduct integer;
  v_new_unrecovered integer;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return; end if;

  select * into v_shop from public.shops where id = v_order.shop_id;
  if not found then return; end if;

  v_short_ref := upper(substr(replace(v_order.id::text, '-', ''), 1, 8));

  -- Award points once when confirmed + paid + phone provided + loyalty enabled.
  if v_order.status = 'confirmed'
     and v_order.payment_status = 'paid'
     and v_order.loyalty_awarded_at is null
     and v_shop.loyalty_enabled
     and v_shop.loyalty_points_per_100_inr > 0
     and v_order.buyer_phone ~ '^\+[1-9][0-9]{7,14}$'
  then
    v_base_earned := (v_order.total_paise * v_shop.loyalty_points_per_100_inr) / 10000;
    v_target_earned := greatest(0, v_base_earned - v_order.loyalty_unrecovered_points);
    v_award := greatest(0, v_target_earned - v_order.loyalty_points_earned);
    if v_award > 0 then
      insert into public.customer_loyalty_accounts (
        shop_id,
        customer_phone,
        buyer_name,
        flat_number,
        points_balance,
        lifetime_earned
      )
      values (
        v_shop.id,
        v_order.buyer_phone,
        v_order.buyer_name,
        v_order.flat_number,
        v_award,
        v_award
      )
      on conflict (shop_id, customer_phone) do update
        set buyer_name = excluded.buyer_name,
            flat_number = case when btrim(excluded.flat_number) <> '' then excluded.flat_number else customer_loyalty_accounts.flat_number end,
            points_balance = customer_loyalty_accounts.points_balance + v_award,
            lifetime_earned = customer_loyalty_accounts.lifetime_earned + v_award,
            updated_at = now()
      returning * into v_account;

      insert into public.loyalty_transactions (
        shop_id, account_id, order_id, delta_points, reason
      )
      values (
        v_shop.id,
        v_account.id,
        v_order.id,
        v_award,
        'Earned on paid order #' || v_short_ref
      );

      update public.orders
      set loyalty_points_earned = v_order.loyalty_points_earned + v_award,
          loyalty_awarded_at = now()
      where id = v_order.id;
    end if;
    return;
  end if;

  -- Reverse earned points if an order is marked unpaid or rejected.
  if (v_order.payment_status = 'unpaid' or v_order.status = 'rejected')
     and v_order.loyalty_awarded_at is not null
     and v_order.loyalty_points_earned > 0
  then
    select * into v_account
    from public.customer_loyalty_accounts
    where shop_id = v_shop.id and customer_phone = v_order.buyer_phone
    for update;

    v_balance := case when found then v_account.points_balance else 0 end;
    v_deduct := least(v_balance, v_order.loyalty_points_earned);
    v_new_unrecovered := v_order.loyalty_unrecovered_points + greatest(0, v_order.loyalty_points_earned - v_deduct);

    if found and v_deduct > 0 then
      update public.customer_loyalty_accounts
      set points_balance = points_balance - v_deduct,
          lifetime_earned = greatest(0, lifetime_earned - v_deduct),
          updated_at = now()
      where id = v_account.id;

      insert into public.loyalty_transactions (
        shop_id, account_id, order_id, delta_points, reason
      )
      values (
        v_shop.id,
        v_account.id,
        v_order.id,
        -v_deduct,
        'Reversed after unpaid update on #' || v_short_ref
      );
    end if;

    update public.orders
    set loyalty_unrecovered_points = v_new_unrecovered,
        loyalty_points_earned = 0,
        loyalty_awarded_at = null
    where id = v_order.id;
  end if;
end;
$$;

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

  if v_order.status = 'confirmed' then
    return jsonb_build_object(
      'order', public.seller_order_json(v_order.id),
      'changed', false
    );
  end if;

  if v_order.status = 'rejected' then
    return jsonb_build_object('error', 'invalid_state');
  end if;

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

  perform public.sync_order_loyalty_award(v_order.id);

  update public.shops
  set revision = revision + 1, updated_at = now()
  where id = v_shop.id;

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

  perform public.sync_order_loyalty_award(v_order.id);

  return jsonb_build_object(
    'order', public.seller_order_json(v_order.id),
    'changed', v_order.payment_status is distinct from p_payment_status
  );
end;
$$;

-- Refund any redeemed loyalty points atomically when a pending order is rejected.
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
  v_account public.customer_loyalty_accounts%rowtype;
  v_short_ref text;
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
  where id = p_order_id and shop_id = v_shop.id
  for update;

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

  update public.orders
  set status = 'rejected', updated_at = now()
  where id = v_order.id;

  if v_order.loyalty_points_redeemed > 0
     and v_order.loyalty_refunded_at is null
     and v_order.buyer_phone ~ '^\+[1-9][0-9]{7,14}$'
  then
    select * into v_account
    from public.customer_loyalty_accounts
    where shop_id = v_shop.id and customer_phone = v_order.buyer_phone
    for update;

    if found then
      v_short_ref := upper(substr(replace(v_order.id::text, '-', ''), 1, 8));

      update public.customer_loyalty_accounts
      set points_balance = points_balance + v_order.loyalty_points_redeemed,
          lifetime_redeemed = greatest(0, lifetime_redeemed - v_order.loyalty_points_redeemed),
          updated_at = now()
      where id = v_account.id;

      insert into public.loyalty_transactions (
        shop_id, account_id, order_id, delta_points, reason
      )
      values (
        v_shop.id,
        v_account.id,
        v_order.id,
        v_order.loyalty_points_redeemed,
        'Refunded points from rejected order #' || v_short_ref
      );

      update public.orders
      set loyalty_refunded_at = now()
      where id = v_order.id;
    end if;
  end if;

  return jsonb_build_object(
    'order', public.seller_order_json(v_order.id),
    'changed', true
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Checkout v3 (loyalty redemption + unit_cost_paise + customer_key)
--    checkout_order_v2 delegates cleanly to v3.
-- ---------------------------------------------------------------------------

create or replace function public.checkout_order_v3(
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
  p_buyer_phone text default '',
  p_loyalty_reward_id uuid default null,
  p_redeem_points integer default 0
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
  v_subtotal integer := 0;
  v_total integer := 0;
  v_total_quantity integer := 0;
  v_lines jsonb := '[]'::jsonb;
  v_line_count integer;
  v_seen text[] := '{}';
  v_fulfillment text := coalesce(nullif(btrim(p_fulfillment_type), ''), 'delivery');
  v_pickup_slot text := btrim(coalesce(p_pickup_slot, ''));
  v_buyer_note text := btrim(coalesce(p_buyer_note, ''));
  v_buyer_phone text := btrim(coalesce(p_buyer_phone, ''));
  v_flat text := btrim(coalesce(p_flat_number, ''));
  v_customer_key text;
  v_account public.customer_loyalty_accounts%rowtype;
  v_reward public.loyalty_rewards%rowtype;
  v_redeem_pts integer := coalesce(p_redeem_points, 0);
  v_max_useful_pts integer;
  v_discount_paise integer := 0;
  v_loyalty_reason text := '';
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
  if v_fulfillment not in ('delivery', 'pickup') then
    return jsonb_build_object('error', 'validation');
  end if;
  if v_fulfillment = 'delivery' and char_length(v_flat) not between 1 and 20 then
    return jsonb_build_object('error', 'validation');
  end if;
  if v_fulfillment = 'pickup' then
    if v_flat = '' then
      v_flat := 'Pickup';
    elsif char_length(v_flat) > 20 then
      return jsonb_build_object('error', 'validation');
    end if;
  end if;
  if p_payment_method is null or p_payment_method not in ('upi', 'cod') then
    return jsonb_build_object('error', 'validation');
  end if;
  if char_length(v_pickup_slot) > 40 or char_length(v_buyer_note) > 200 then
    return jsonb_build_object('error', 'validation');
  end if;
  if v_buyer_phone <> '' and v_buyer_phone !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('error', 'validation');
  end if;
  if v_redeem_pts < 0 or v_redeem_pts > 100000 then
    return jsonb_build_object('error', 'validation');
  end if;
  if p_loyalty_reward_id is not null and v_redeem_pts > 0 then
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

    v_subtotal := v_subtotal + (v_item.price_paise * v_quantity);
    v_total_quantity := v_total_quantity + v_quantity;
    v_lines := v_lines || jsonb_strip_nulls(
      jsonb_build_object(
        'itemId', v_item.id,
        'name', v_item.name,
        'quantity', v_quantity,
        'unitPricePaise', v_item.price_paise,
        'unitCostPaise', v_item.cost_price_paise
      )
    );
  end loop;

  if v_total_quantity > 20 then
    return jsonb_build_object('error', 'validation');
  end if;

  -- Handle optional loyalty reward or points redemption
  if p_loyalty_reward_id is not null or v_redeem_pts > 0 then
    if not v_shop.loyalty_enabled then
      return jsonb_build_object('error', 'loyalty_disabled');
    end if;
    if v_buyer_phone = '' then
      return jsonb_build_object('error', 'loyalty_phone_required');
    end if;

    select * into v_account
    from public.customer_loyalty_accounts
    where shop_id = v_shop.id and customer_phone = v_buyer_phone
    for update;

    if not found then
      return jsonb_build_object('error', 'insufficient_loyalty_points');
    end if;

    if p_loyalty_reward_id is not null then
      select * into v_reward
      from public.loyalty_rewards
      where id = p_loyalty_reward_id and shop_id = v_shop.id and active = true;

      if not found then
        return jsonb_build_object('error', 'loyalty_reward_invalid');
      end if;
      if v_subtotal < v_reward.min_order_paise then
        return jsonb_build_object('error', 'loyalty_min_order_not_met');
      end if;
      if v_account.points_balance < v_reward.points_cost then
        return jsonb_build_object('error', 'insufficient_loyalty_points');
      end if;

      v_redeem_pts := v_reward.points_cost;
      v_discount_paise := least(v_subtotal, v_reward.discount_paise);
      v_loyalty_reason := 'Redeemed reward: ' || v_reward.title;
    else
      if v_account.points_balance < v_redeem_pts then
        return jsonb_build_object('error', 'insufficient_loyalty_points');
      end if;
      v_max_useful_pts := ceil(v_subtotal::numeric / greatest(1, v_shop.loyalty_point_value_paise))::integer;
      v_redeem_pts := least(v_redeem_pts, v_max_useful_pts);
      v_discount_paise := least(v_subtotal, v_redeem_pts * v_shop.loyalty_point_value_paise);
      v_loyalty_reason := 'Redeemed ' || v_redeem_pts::text || ' points at checkout';
    end if;
  end if;

  v_total := greatest(0, v_subtotal - v_discount_paise);

  v_customer_key := case
    when v_buyer_phone <> '' then v_buyer_phone
    else 'name:' || lower(btrim(p_buyer_name)) || '|flat:' || lower(v_flat)
  end;

  insert into public.orders (
    shop_id,
    idempotency_key,
    request_hash,
    buyer_name,
    flat_number,
    payment_method,
    payment_status,
    total_paise,
    fulfillment_type,
    pickup_slot,
    buyer_note,
    buyer_phone,
    customer_key,
    loyalty_points_redeemed,
    loyalty_discount_paise,
    loyalty_reward_id
  )
  values (
    v_shop.id,
    p_idempotency_key,
    p_request_hash,
    btrim(p_buyer_name),
    v_flat,
    p_payment_method,
    case when v_total = 0 then 'paid' else 'unpaid' end,
    v_total,
    v_fulfillment,
    v_pickup_slot,
    v_buyer_note,
    v_buyer_phone,
    v_customer_key,
    v_redeem_pts,
    v_discount_paise,
    p_loyalty_reward_id
  )
  returning id into v_order_id;

  insert into public.order_lines (order_id, item_id, name, quantity, unit_price_paise, unit_cost_paise)
  select
    v_order_id,
    line ->> 'itemId',
    line ->> 'name',
    (line ->> 'quantity')::integer,
    (line ->> 'unitPricePaise')::integer,
    case when line ? 'unitCostPaise' then (line ->> 'unitCostPaise')::integer else null end
  from jsonb_array_elements(v_lines) as line;

  if v_redeem_pts > 0 and v_account.id is not null then
    update public.customer_loyalty_accounts
    set points_balance = points_balance - v_redeem_pts,
        lifetime_redeemed = lifetime_redeemed + v_redeem_pts,
        updated_at = now()
    where id = v_account.id;

    insert into public.loyalty_transactions (
      shop_id, account_id, order_id, delta_points, reason
    )
    values (
      v_shop.id,
      v_account.id,
      v_order_id,
      -v_redeem_pts,
      v_loyalty_reason
    );
  elsif v_buyer_phone <> '' then
    insert into public.customer_loyalty_accounts (
      shop_id, customer_phone, buyer_name, flat_number, points_balance
    )
    values (
      v_shop.id, v_buyer_phone, btrim(p_buyer_name), v_flat, 0
    )
    on conflict (shop_id, customer_phone) do nothing;
  end if;

  return jsonb_build_object(
    'replayed', false,
    'shopName', v_shop.name,
    'shopPhone', v_shop.phone,
    'order', public.order_receipt_json(v_order_id)
  );
end;
$$;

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
language sql
security definer
set search_path = public, pg_temp
as $$
  select public.checkout_order_v3(
    p_shop_slug,
    p_idempotency_key,
    p_request_hash,
    p_items,
    p_buyer_name,
    p_flat_number,
    p_payment_method,
    p_fulfillment_type,
    p_pickup_slot,
    p_buyer_note,
    p_buyer_phone,
    null,
    0
  );
$$;

-- ---------------------------------------------------------------------------
-- 6. Catalog costPricePaise / minMarginBps & last_restocked_at tracking
-- ---------------------------------------------------------------------------

create or replace function public.add_shop_item_v3(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_name text,
  p_description text,
  p_price_paise integer,
  p_stock integer,
  p_category text default '',
  p_dietary text default 'veg',
  p_image_url text default '',
  p_cost_price_paise integer default null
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
  if p_cost_price_paise is not null and (p_cost_price_paise < 0 or p_cost_price_paise > 1000000) then
    return jsonb_build_object('error', 'validation', 'field', 'costPricePaise');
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
    cost_price_paise,
    stock,
    sold_out,
    position,
    category,
    dietary,
    image_url,
    last_restocked_at
  )
  values (
    v_shop.id,
    v_item_id,
    btrim(p_name),
    coalesce(btrim(p_description), ''),
    p_price_paise,
    p_cost_price_paise,
    p_stock,
    p_stock = 0,
    v_position,
    v_category,
    v_dietary,
    v_image_url,
    case when p_stock > 0 then now() else null end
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
language sql
security definer
set search_path = public, pg_temp
as $$
  select public.add_shop_item_v3(
    p_shop_slug,
    p_owner_user_id,
    p_name,
    p_description,
    p_price_paise,
    p_stock,
    p_category,
    p_dietary,
    p_image_url,
    null
  );
$$;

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

  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    if jsonb_typeof(v_change) <> 'object' then
      return jsonb_build_object('error', 'validation');
    end if;

    if exists (
      select 1
      from jsonb_object_keys(v_change) as k(key)
      where k.key not in (
        'itemId', 'name', 'description', 'pricePaise', 'costPricePaise', 'minMarginBps',
        'stock', 'soldOut', 'category', 'dietary', 'imageUrl', 'archived', 'position'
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

    if v_change ? 'costPricePaise' and jsonb_typeof(v_change -> 'costPricePaise') <> 'null' then
      if jsonb_typeof(v_change -> 'costPricePaise') <> 'number' then
        return jsonb_build_object('error', 'cost_price_invalid');
      end if;
      v_value_text := v_change ->> 'costPricePaise';
      if v_value_text !~ '^[0-9]{1,7}$' then
        return jsonb_build_object('error', 'cost_price_invalid');
      end if;
      v_int := v_value_text::integer;
      if v_int < 0 or v_int > 1000000 then
        return jsonb_build_object('error', 'cost_price_invalid');
      end if;
    end if;

    if v_change ? 'minMarginBps' and jsonb_typeof(v_change -> 'minMarginBps') <> 'null' then
      if jsonb_typeof(v_change -> 'minMarginBps') <> 'number' then
        return jsonb_build_object('error', 'margin_invalid');
      end if;
      v_value_text := v_change ->> 'minMarginBps';
      if v_value_text !~ '^[0-9]{1,4}$' or v_value_text::integer > 9000 then
        return jsonb_build_object('error', 'margin_invalid');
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

  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    v_item_id := v_change ->> 'itemId';
    update public.shop_items
    set name = case when v_change ? 'name' then btrim(v_change ->> 'name') else name end,
        description = case when v_change ? 'description' then btrim(v_change ->> 'description') else description end,
        price_paise = case when v_change ? 'pricePaise' then (v_change ->> 'pricePaise')::integer else price_paise end,
        cost_price_paise = case
          when v_change ? 'costPricePaise' and jsonb_typeof(v_change -> 'costPricePaise') = 'null' then null
          when v_change ? 'costPricePaise' then (v_change ->> 'costPricePaise')::integer
          else cost_price_paise
        end,
        min_margin_bps = case
          when v_change ? 'minMarginBps' and jsonb_typeof(v_change -> 'minMarginBps') = 'null' then null
          when v_change ? 'minMarginBps' then (v_change ->> 'minMarginBps')::integer
          else min_margin_bps
        end,
        last_restocked_at = case
          when v_change ? 'stock' and (v_change ->> 'stock')::integer > stock then now()
          else last_restocked_at
        end,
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

-- ---------------------------------------------------------------------------
-- 7. BI Settings RPC
-- ---------------------------------------------------------------------------

create or replace function public.update_bi_settings(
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
  v_min_margin integer;
  v_inactive_days integer;
  v_loyalty_enabled boolean;
  v_pts_per_100 integer;
  v_pt_value integer;
  v_fields integer := 0;
  v_val text;
begin
  if p_shop_slug is null or p_owner_user_id is null or p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    return jsonb_build_object('error', 'validation');
  end if;

  if exists (
    select 1 from jsonb_object_keys(p_settings) as k(key)
    where k.key not in (
      'minProfitMarginBps',
      'retentionInactiveDays',
      'loyaltyEnabled',
      'loyaltyPointsPer100Inr',
      'loyaltyPointValuePaise'
    )
  ) then
    return jsonb_build_object('error', 'unknown_field');
  end if;

  if p_settings ? 'minProfitMarginBps' then
    if jsonb_typeof(p_settings -> 'minProfitMarginBps') <> 'number' then
      return jsonb_build_object('error', 'margin_invalid');
    end if;
    v_val := p_settings ->> 'minProfitMarginBps';
    if v_val !~ '^[0-9]{1,4}$' or v_val::integer > 9000 then
      return jsonb_build_object('error', 'margin_invalid');
    end if;
    v_min_margin := v_val::integer;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'retentionInactiveDays' then
    if jsonb_typeof(p_settings -> 'retentionInactiveDays') <> 'number' then
      return jsonb_build_object('error', 'inactive_days_invalid');
    end if;
    v_val := p_settings ->> 'retentionInactiveDays';
    if v_val !~ '^[0-9]{1,3}$' or v_val::integer < 1 or v_val::integer > 365 then
      return jsonb_build_object('error', 'inactive_days_invalid');
    end if;
    v_inactive_days := v_val::integer;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'loyaltyEnabled' then
    if jsonb_typeof(p_settings -> 'loyaltyEnabled') <> 'boolean' then
      return jsonb_build_object('error', 'loyalty_enabled_invalid');
    end if;
    v_loyalty_enabled := (p_settings ->> 'loyaltyEnabled')::boolean;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'loyaltyPointsPer100Inr' then
    if jsonb_typeof(p_settings -> 'loyaltyPointsPer100Inr') <> 'number' then
      return jsonb_build_object('error', 'loyalty_rate_invalid');
    end if;
    v_val := p_settings ->> 'loyaltyPointsPer100Inr';
    if v_val !~ '^[0-9]{1,3}$' or v_val::integer > 100 then
      return jsonb_build_object('error', 'loyalty_rate_invalid');
    end if;
    v_pts_per_100 := v_val::integer;
    v_fields := v_fields + 1;
  end if;

  if p_settings ? 'loyaltyPointValuePaise' then
    if jsonb_typeof(p_settings -> 'loyaltyPointValuePaise') <> 'number' then
      return jsonb_build_object('error', 'loyalty_value_invalid');
    end if;
    v_val := p_settings ->> 'loyaltyPointValuePaise';
    if v_val !~ '^[0-9]{1,5}$' or v_val::integer < 10 or v_val::integer > 10000 then
      return jsonb_build_object('error', 'loyalty_value_invalid');
    end if;
    v_pt_value := v_val::integer;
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
  set min_profit_margin_bps = coalesce(v_min_margin, min_profit_margin_bps),
      retention_inactive_days = coalesce(v_inactive_days, retention_inactive_days),
      loyalty_enabled = coalesce(v_loyalty_enabled, loyalty_enabled),
      loyalty_points_per_100_inr = coalesce(v_pts_per_100, loyalty_points_per_100_inr),
      loyalty_point_value_paise = coalesce(v_pt_value, loyalty_point_value_paise),
      updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object('biSettings', public.seller_bi_settings_json(v_shop.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Function grants: service_role only
-- ---------------------------------------------------------------------------

revoke all on function public.menu_json_v2(uuid, boolean) from public, anon, authenticated;
revoke all on function public.seller_bi_settings_json(uuid) from public, anon, authenticated;
revoke all on function public.order_receipt_json(uuid) from public, anon, authenticated;
revoke all on function public.seller_order_json(uuid) from public, anon, authenticated;
revoke all on function public.sync_order_loyalty_award(uuid) from public, anon, authenticated;
revoke all on function public.confirm_order(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reject_order(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_order_payment_status(text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.checkout_order_v3(text, uuid, text, jsonb, text, text, text, text, text, text, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.checkout_order_v2(text, uuid, text, jsonb, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.add_shop_item_v3(text, uuid, text, text, integer, integer, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.add_shop_item_v2(text, uuid, text, text, integer, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.update_shop_items_catalog(text, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.update_bi_settings(text, uuid, jsonb) from public, anon, authenticated;

grant execute on function public.menu_json_v2(uuid, boolean) to service_role;
grant execute on function public.seller_bi_settings_json(uuid) to service_role;
grant execute on function public.order_receipt_json(uuid) to service_role;
grant execute on function public.seller_order_json(uuid) to service_role;
grant execute on function public.sync_order_loyalty_award(uuid) to service_role;
grant execute on function public.confirm_order(text, uuid, uuid) to service_role;
grant execute on function public.reject_order(text, uuid, uuid) to service_role;
grant execute on function public.set_order_payment_status(text, uuid, uuid, text) to service_role;
grant execute on function public.checkout_order_v3(text, uuid, text, jsonb, text, text, text, text, text, text, text, uuid, integer) to service_role;
grant execute on function public.checkout_order_v2(text, uuid, text, jsonb, text, text, text, text, text, text, text) to service_role;
grant execute on function public.add_shop_item_v3(text, uuid, text, text, integer, integer, text, text, text, integer) to service_role;
grant execute on function public.add_shop_item_v2(text, uuid, text, text, integer, integer, text, text, text) to service_role;
grant execute on function public.update_shop_items_catalog(text, uuid, integer, jsonb, jsonb) to service_role;
grant execute on function public.update_bi_settings(text, uuid, jsonb) to service_role;

-- Avoid emitting ₹0 UPI instructions if loyalty discount covered 100% of total.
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
    and o.total_paise > 0
    and nullif(s.upi_id, '') is not null;
$$;

revoke all on function public.order_upi_payment_by_capability(uuid) from public, anon, authenticated;
grant execute on function public.order_upi_payment_by_capability(uuid) to service_role;
