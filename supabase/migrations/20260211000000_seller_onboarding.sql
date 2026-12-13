-- DukaanLive self-serve seller onboarding.
--
-- Additive only: existing shops, menus, orders, pinned /s/<slug> URLs and every
-- function from the core migration are left untouched. This migration adds two
-- service-role-only functions:
--
--   create_shop      first shop for a verified seller, one per account
--   add_shop_item    a new catalog product on a shop the seller owns
--
-- Both take the owner id as an argument from the Next.js server, which derives
-- it from the verified Supabase session. Nothing here is executable by anon or
-- authenticated, so a browser can never call these directly.

-- ---------------------------------------------------------------------------
-- Create the seller's shop.
--
-- * One shop per seller for this scope: a repeat submit returns the shop that
--   already exists instead of creating a second one.
-- * A per-seller advisory lock serialises double submits from the same account.
-- * A slug that belongs to another shop is reported as `slug_taken` through the
--   unique constraint, so two sellers racing for the same link cannot both win.
-- ---------------------------------------------------------------------------

create or replace function public.create_shop(
  p_owner_user_id uuid,
  p_name text,
  p_slug text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.shops%rowtype;
begin
  if p_owner_user_id is null then
    return jsonb_build_object('error', 'validation', 'field', 'owner');
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    return jsonb_build_object('error', 'validation', 'field', 'name');
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$' then
    return jsonb_build_object('error', 'validation', 'field', 'slug');
  end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('error', 'validation', 'field', 'phone');
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('dukaanlive:seller:' || p_owner_user_id::text, 0)
  );

  select * into v_existing
  from public.shops
  where owner_user_id = p_owner_user_id
  order by created_at asc, id asc
  limit 1;

  if found then
    return jsonb_build_object('status', 'existing', 'slug', v_existing.slug);
  end if;

  begin
    insert into public.shops (slug, name, phone, owner_user_id)
    values (p_slug, btrim(p_name), p_phone, p_owner_user_id);
  exception
    when unique_violation then
      -- The link belongs to another seller. Nothing was written.
      return jsonb_build_object('status', 'slug_taken');
  end;

  return jsonb_build_object('status', 'created', 'slug', p_slug);
end;
$$;

-- ---------------------------------------------------------------------------
-- Add a product to an owned shop.
--
-- * Same per-shop advisory lock as checkout, confirm and publish, so a new
--   product serialises with every other menu write on that shop.
-- * Ownership is re-checked inside the transaction: an unknown or foreign slug
--   is indistinguishable from a missing one.
-- * The item id is generated here (readable name + random suffix) and retried
--   until it is unique inside the shop, so two products with the same name
--   never collide and the client never chooses an id.
-- * Adding a product bumps the menu revision exactly like publish, so any
--   in-progress draft targeting the old revision is reported stale rather than
--   silently overwritten.
-- ---------------------------------------------------------------------------

create or replace function public.add_shop_item(
  p_shop_slug text,
  p_owner_user_id uuid,
  p_name text,
  p_description text,
  p_price_paise integer,
  p_stock integer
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
    position
  )
  values (
    v_shop.id,
    v_item_id,
    btrim(p_name),
    coalesce(p_description, ''),
    p_price_paise,
    p_stock,
    p_stock = 0,
    v_position
  );

  update public.shops
  set revision = revision + 1, updated_at = now()
  where id = v_shop.id;

  return jsonb_build_object(
    'itemId', v_item_id,
    'menu', public.menu_json(v_shop.id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Function grants: service_role only, exactly like the core functions.
-- ---------------------------------------------------------------------------

revoke all on function public.create_shop(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.add_shop_item(text, uuid, text, text, integer, integer) from public, anon, authenticated;

grant execute on function public.create_shop(uuid, text, text, text) to service_role;
grant execute on function public.add_shop_item(text, uuid, text, text, integer, integer) to service_role;
