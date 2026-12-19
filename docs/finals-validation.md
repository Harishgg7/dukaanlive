# Finals release validation

- Full suite: 198 tests across 57 suites passed; typecheck and production build passed.
- Affected HTTP and lifecycle suites rerun after security correction: 10 passed; HTTP forged-field regression rerun: 3 passed.
- Chrome browser with isolated PostgreSQL-compatible PGlite database and local Auth/PostgREST test server: delivery checkout, INR 140 server total, idempotent request, private status privacy headers, automatic seller refresh, preservation of unpublished menu edits, confirmation, stock 6 -> 4, pickup checkout and UPI amount INR 70, ready for pickup, completed, buyer refresh and seller reload passed; final stock stayed 3.
- Loyalty: receipt under victim phone plus unverified or mismatched phone fails redemption; receipt alone reveals no balance. Verified phone is derived server-side from Supabase Auth getUser; guest request fields cannot provide it. Public rewards and guest checkout remain available. Buyer phone-verification enrollment is not implemented in this release, so ordinary guest buyers cannot view or redeem points.
- Production migration applied transactionally through Supabase SQL Editor; lifecycle_ready returned true.
- Email delivery and real phone OTP/provider enrollment were not validated by the synthetic browser run. Password recovery uses the existing Supabase mail provider; inbox delivery remains an external check.
- No WhatsApp message or real payment was sent by these tests.
