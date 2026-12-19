-- ---------------------------------------------------------------------------
-- Finals: extended order lifecycle + verified loyalty ownership.
--
-- ADDITIVE ONLY. Every earlier migration file is left untouched; this file is
-- applied after 20260214000000_business_intelligence.sql and replaces the
-- functions whose behaviour changes. Existing rows stay valid:
--
--   * the status check is widened (never narrowed) so pending / confirmed /
--     rejected orders written before this migration keep loading;
--   * pending -> confirmed keeps its exact stock behaviour (deduct once);
--   * confirmed -> ready_for_pickup -> completed never touches stock, totals,
--     payment or the menu revision;
--   * reject is only legal from pending;
--   * payment stays independent of fulfilment state;
--   * loyalty redemption requires a server-derived Auth-verified phone plus
--     a matching receipt. Guest-provided phone numbers never authorize points.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Status domain: five states. Widening only, so stored rows are untouched.
-- ---------------------------------------------------------------------------
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (
    status in ('pending', 'confirmed', 'ready_for_pickup', 'completed', 'rejected')
  );

-- ---------------------------------------------------------------------------
-- 2. Loyalty earning now covers every accepted state.
--    (An accepted order can be paid while confirmed, ready or completed.)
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

  -- Award points once when accepted + paid + phone provided + loyalty enabled.
  if v_order.status in ('confirmed', 'ready_for_pickup', 'completed')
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

-- ---------------------------------------------------------------------------
-- 3. confirm_order: the only transition that moves stock, and only from
--    pending. Already-confirmed stays idempotent; every later state is a 409
--    instead of silently deducting the same stock a second time.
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
  where id = p_order_id and shop_id = v_shop.id
  for update;

  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if v_order.status = 'confirmed' then
    return jsonb_build_object(
      'order', public.seller_order_json(v_order.id),
      'changed', false
    );
  end if;

  if v_order.status <> 'pending' then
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

-- ---------------------------------------------------------------------------
-- 4. advance_order_status: confirmed -> ready_for_pickup -> completed.
--    Never moves stock, never touches totals or payment, never bumps the menu
--    revision (the menu did not change), and is idempotent per target state.
-- ---------------------------------------------------------------------------
create or replace function public.advance_order_status(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_order_id uuid,
  p_target_status text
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
  if p_target_status is null
     or p_target_status not in ('ready_for_pickup', 'completed')
  then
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

  if v_order.status = p_target_status then
    return jsonb_build_object(
      'order', public.seller_order_json(v_order.id),
      'changed', false
    );
  end if;

  if p_target_status = 'ready_for_pickup' then
    if v_order.status <> 'confirmed' then
      return jsonb_build_object('error', 'invalid_state');
    end if;
  else
    if v_order.status <> 'ready_for_pickup' then
      return jsonb_build_object('error', 'invalid_state');
    end if;
  end if;

  update public.orders
  set status = p_target_status, updated_at = now()
  where id = v_order.id;

  perform public.sync_order_loyalty_award(v_order.id);

  return jsonb_build_object(
    'order', public.seller_order_json(v_order.id),
    'changed', true
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. reject_order: pending only. Anything already accepted is a 409, and a
--    repeated reject stays idempotent.
-- ---------------------------------------------------------------------------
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

  if v_order.status <> 'pending' then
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
-- 6. UPI payment eligibility: any accepted unpaid UPI order, not only
--    'confirmed'. A rejected or pending order still exposes no payment details.
-- ---------------------------------------------------------------------------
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
    and o.status in ('confirmed', 'ready_for_pickup', 'completed')
    and o.payment_method = 'upi'
    and o.payment_status = 'unpaid'
    and o.total_paise > 0
    and nullif(s.upi_id, '') is not null;
$$;

-- ---------------------------------------------------------------------------
-- 7. Verified loyalty ownership by receipt capability.
--
--    A capability is a secret the buyer already holds for one of their own
--    orders in this shop. Only that capability reveals (or spends) the points
--    of the phone attached to that order, so a typed phone number alone can
--    never expose or redeem another buyer's balance.
-- ---------------------------------------------------------------------------
create or replace function public.loyalty_status_by_capability(
  p_shop_slug text,
  p_capability uuid,
  p_verified_phone text default null
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'loyaltyEnabled', s.loyalty_enabled,
    'pointsPer100Inr', s.loyalty_points_per_100_inr,
    'pointValuePaise', s.loyalty_point_value_paise,
    'pointsBalance', coalesce(a.points_balance, 0),
    'rewards', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'title', r.title,
          'description', r.description,
          'points_cost', r.points_cost,
          'discount_paise', r.discount_paise,
          'min_order_paise', r.min_order_paise,
          'active', r.active,
          'created_at', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        )
        order by r.points_cost
      )
      from public.loyalty_rewards r
      where r.shop_id = s.id and r.active
    ), '[]'::jsonb)
  )
  from public.shops s
  join public.orders o
    on o.shop_id = s.id
   and o.status_capability = p_capability
   and o.buyer_phone = p_verified_phone
   and o.buyer_phone ~ '^\+[1-9][0-9]{7,14}$'
  left join public.customer_loyalty_accounts a
    on a.shop_id = s.id
   and a.customer_phone = o.buyer_phone
  where s.slug = p_shop_slug;
$$;

-- ---------------------------------------------------------------------------
-- 8. checkout_order_v4: identical to v3, plus the capability gate on loyalty
--    redemption. Guest checkout (no phone, no redemption) is unchanged, and a
--    guest order still returns a receipt capability for its private status page.
-- ---------------------------------------------------------------------------
create or replace function public.checkout_order_v4(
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
  p_redeem_points integer default 0,
  p_loyalty_capability uuid default null,
  p_verified_phone text default null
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
  v_owns_capability boolean := false;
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

  -- Handle optional loyalty reward or points redemption.
  if p_loyalty_reward_id is not null or v_redeem_pts > 0 then
    if not v_shop.loyalty_enabled then
      return jsonb_build_object('error', 'loyalty_disabled');
    end if;
    if v_buyer_phone = '' then
      return jsonb_build_object('error', 'loyalty_phone_required');
    end if;

    if p_verified_phone is null or p_verified_phone <> v_buyer_phone then
      return jsonb_build_object('error', 'loyalty_phone_verification_required');
    end if;

    -- Additional receipt binding: the capability must belong to an order in this shop
    -- that was placed with exactly this phone number.
    if p_loyalty_capability is null then
      return jsonb_build_object('error', 'loyalty_capability_required');
    end if;

    select exists (
      select 1
      from public.orders o
      where o.shop_id = v_shop.id
        and o.status_capability = p_loyalty_capability
        and o.buyer_phone = v_buyer_phone
    ) into v_owns_capability;

    if not v_owns_capability then
      return jsonb_build_object('error', 'loyalty_capability_invalid');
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

-- checkout_order_v2 stays the guest-safe entry point: no loyalty, therefore no
-- capability to prove, and it can never spend anyone's points.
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
  select public.checkout_order_v4(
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
    0,
    null
  );
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants: service_role only, exactly like every other mutation here.
-- ---------------------------------------------------------------------------
revoke all on function public.sync_order_loyalty_award(uuid) from public, anon, authenticated;
revoke all on function public.confirm_order(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reject_order(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.advance_order_status(text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.order_upi_payment_by_capability(uuid) from public, anon, authenticated;
revoke all on function public.loyalty_status_by_capability(text, uuid, text) from public, anon, authenticated;
revoke all on function public.checkout_order_v4(text, uuid, text, jsonb, text, text, text, text, text, text, text, uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.checkout_order_v2(text, uuid, text, jsonb, text, text, text, text, text, text, text) from public, anon, authenticated;

grant execute on function public.sync_order_loyalty_award(uuid) to service_role;
grant execute on function public.confirm_order(text, uuid, uuid) to service_role;
grant execute on function public.reject_order(text, uuid, uuid) to service_role;
grant execute on function public.advance_order_status(text, uuid, uuid, text) to service_role;
grant execute on function public.order_upi_payment_by_capability(uuid) to service_role;
grant execute on function public.loyalty_status_by_capability(text, uuid, text) to service_role;
grant execute on function public.checkout_order_v4(text, uuid, text, jsonb, text, text, text, text, text, text, text, uuid, integer, uuid, text) to service_role;
grant execute on function public.checkout_order_v2(text, uuid, text, jsonb, text, text, text, text, text, text, text) to service_role;
