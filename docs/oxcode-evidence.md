# OxCode work evidence

This file records the actual agent session that produced the core workstream.
It is committed with the work so the history is auditable without relying on
memory or narration.

## Session

| Item | Value |
| --- | --- |
| Agent | OxCode (Oxlo.ai coding agent) |
| Date | 2026-12-13 (workspace session folder) |
| Workspace | `C:\Users\harish\Documents\Codex\2026-12-13\dukaanlive` |
| Shell | Windows `cmd.exe`, `npm.cmd` for npm commands |
| Node / npm | v24.16.0 / 11.13.0 |
| Git | existing repository preserved, no remote configured, no push |

## Installed versions (from `npm ls --depth=0`)

`next@16.5.1`, `react@19.3.1`, `react-dom@19.3.1`,
`@supabase/ssr@0.12.7`, `@supabase/supabase-js@2.120.0`,
`typescript@5.9.3`, `tailwindcss@4.3.5`, `@tailwindcss/postcss@4.3.5`,
`postcss@8.5.35`, `tsx@4.23.15`, `@electric-sql/pglite@0.6.3`,
`server-only@0.0.1`, `@types/node@24.19.5`, `@types/react@19.3.3`,
`@types/react-dom@19.3.0`.

The outdated untracked Express scaffold `package.json`/`package-lock.json`
was replaced in place; `express` and `pg` are gone from both files and no
Express code exists in the repository.

## Next.js 16.5.1 local docs read before app code

Read from `node_modules/next/dist/docs`:

- `app/api-reference/file-conventions/route.md` — route handlers, async
  `params`, cookies in handlers, dynamic GET behaviour.
- `app/api-reference/functions/cookies.md` — `await cookies()`, read/write
  rules in Server Components vs Server Functions/Route Handlers.
- `app/guides/server-actions.md` — Origin/Host CSRF check, body limits,
  sequential dispatch, "treat every action as an untrusted entry point".
- `app/getting-started/mutating-data.md` — server functions, `useActionState`,
  cookie mutation and redirect patterns.
- `app/getting-started/proxy.md` — Next 16 renamed middleware to Proxy;
  `proxy.ts` location and matcher.
- `app/api-reference/file-conventions/dynamic-routes.md` — `params` is a
  Promise; `generateStaticParams` behaviour.
- `app/guides/authentication.md` — auth guidance and Supabase reference.
- `app/api-reference/config/typescript.md` — `next-env.d.ts` is generated and
  should be git-ignored (done in `.gitignore`).

## Commands and observed results

| Command | Result |
| --- | --- |
| `npm.cmd install` | installed Next 16.5.1 + compatible React 19.3.1 |
| `node work/sql-smoke.mjs` | PGlite accepted the migration; checkout, replay, confirm, publish and stale-revision paths returned expected JSON |
| `npm.cmd run typecheck` | clean (`tsc --noEmit`, strict) |
| `npm.cmd test` | 47 tests, 15 suites, 47 pass, 0 fail |
| `npm.cmd run build` | success; routes: `/`, `/seller/sign-in`, 6 API routes, Proxy |
| `next start` on port 3100 + `curl.exe` | `/` 200, `/seller/sign-in` 200, missing-service 503s, invalid JSON 400, cross-origin seller write 403, bad slug 404 |

Raw logs are kept locally in the git-ignored `outputs/` directory:
`build-foundation.log`, `build-core.log`, `build-core-2.log`, `test-1.log`,
`test-2.log`, `runtime-smoke.log`.

Test coverage worth noting (all executed, not asserted by hand):

- Contract parsers and limits, fixture integrity, money formatting and the
  WhatsApp bill.
- Adaption over a real local HTTP seam: bearer header, model, `json_object`,
  unknown ids, stale revision, loose patches, malformed output, provider 500,
  timeout, missing key, and evidence-log behaviour (no evidence for rejected
  output).
- Real Postgres (PGlite) with the production migration and a Supabase-style
  `auth` bootstrap: RLS on every table, no anon/authenticated grants, anon
  cannot execute RPCs, checkout replay and idempotency conflict, missing/
  sold-out/over-stock lines, confirm once + retry, reject never moves stock,
  no oversell under competing confirms, publish/stale revision/ownership/
  bounds, multi-shop isolation, and `supabase/seed.sql` matching the fixtures.

## Commits

- Foundation and contracts: `0cadac7` (`chore: scaffold Next.js foundation,
  shared contracts and fixtures`).
- Tested core: the commit containing this file. Run `git log --format=full`
  and look for `Co-authored-by: OxCode
  <348304377+oxcode-agent@users.noreply.github.com>` on both commits.

## Boundaries respected

- No cloud projects created, no deploy, no push, no remote changes.
- No global settings or system configuration changed; no other checkout
  touched.
- No secret values were read or printed. `.env.local` (if present) was left
  untouched and unread; only variable names are documented in `.env.example`
  and the README.
- Tests use a fake, local-only provider key and a local HTTP mock; no live
  Adaption call was made.
- Hosted Supabase verification and a live Adaption completion remain pending
  because no credentials are available in this checkout.

## Finals implementation

OxCode implemented the dashboard loading fix, fulfilment states, recovery pages, and initial regression tests in `codex/finals-fulfilment`. Its implementation run completed, but its commit operation was refused. A follow-up hit `trial_exhausted`; Codex then independently corrected the loyalty proof to require a Supabase Auth-verified phone, reviewed the changes, and ran release checks. The commit attribution records OxCode's actual contribution; it does not claim OxCode performed the final security correction. Local OxCode logs are retained outside source control.
