-- Fictional seed data for DukaanLive. Mirrors src/lib/fixtures.ts.
--
-- Steps:
--   1. Create the seller user in Supabase Auth (Dashboard > Authentication >
--      Users > Add user) with email `meena@example.com` and a password you
--      choose. Confirm the email if email confirmation is enabled.
--   2. Run this file in the Supabase SQL editor (or `psql`).
--   3. Sign in at /seller/sign-in with that email and password.
--
-- Re-running is safe: the shop, items and orders are upserted by stable keys.
-- The seed raises a clear error instead of inserting an ownerless shop when the
-- Auth user does not exist yet.

do $$
declare
  v_user_id uuid;
  v_shop_id uuid;
begin
  select id into v_user_id
  from auth.users
  where email = 'meena@example.com'
  limit 1;

  if v_user_id is null then
    raise exception
      'Create the Supabase Auth user meena@example.com before running supabase/seed.sql';
  end if;

  insert into public.shops (slug, name, phone, owner_user_id, revision)
  values ('meenas-tiffin', 'Meena''s Tiffin', '+12025550142', v_user_id, 3)
  on conflict (slug) do update
    set owner_user_id = excluded.owner_user_id,
        name = excluded.name,
        phone = excluded.phone
  returning id into v_shop_id;

  insert into public.shop_items
    (shop_id, id, name, description, price_paise, stock, sold_out, position)
  values
    (v_shop_id, 'lemon-rice', 'Lemon Rice',
     'Tangy lemon rice with peanuts and curry leaves.', 6000, 8, false, 0),
    (v_shop_id, 'dosa', 'Dosa',
     'Crisp dosa served with coconut chutney.', 5000, 6, false, 1)
  on conflict (shop_id, id) do update
    set name = excluded.name,
        description = excluded.description,
        price_paise = excluded.price_paise,
        stock = excluded.stock,
        sold_out = excluded.sold_out,
        position = excluded.position,
        updated_at = now();

  -- Fictional residents. Current stock is the seller's latest published
  -- value, so it does not need to replay these orders.
  insert into public.orders (
    id, shop_id, idempotency_key, request_hash, buyer_name, flat_number,
    payment_method, status, payment_status, total_paise, created_at, updated_at
  )
  values
    ('11111111-1111-4111-8111-111111111111', v_shop_id,
     '44444444-4444-4444-8444-444444444441', repeat('a', 64),
     'Aarti Sharma', 'B-402', 'cod', 'pending', 'unpaid', 17000,
     '2026-02-10T05:30:00Z', '2026-02-10T05:30:00Z'),
    ('22222222-2222-4222-8222-222222222222', v_shop_id,
     '44444444-4444-4444-8444-444444444442', repeat('b', 64),
     'Rahul Verma', 'A-101', 'upi', 'confirmed', 'paid', 5000,
     '2026-02-10T04:15:00Z', '2026-02-10T04:15:00Z'),
    ('33333333-3333-4333-8333-333333333333', v_shop_id,
     '44444444-4444-4444-8444-444444444443', repeat('c', 64),
     'Farah Khan', 'C-203', 'cod', 'rejected', 'unpaid', 6000,
     '2026-02-09T12:45:00Z', '2026-02-09T12:45:00Z')
  on conflict (id) do nothing;

  insert into public.order_lines (order_id, item_id, name, quantity, unit_price_paise)
  values
    ('11111111-1111-4111-8111-111111111111', 'lemon-rice', 'Lemon Rice', 2, 6000),
    ('11111111-1111-4111-8111-111111111111', 'dosa', 'Dosa', 1, 5000),
    ('22222222-2222-4222-8222-222222222222', 'dosa', 'Dosa', 1, 5000),
    ('33333333-3333-4333-8333-333333333333', 'lemon-rice', 'Lemon Rice', 1, 6000)
  on conflict (order_id, item_id) do nothing;
end
$$;
