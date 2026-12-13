# Adaption AI integration

Core owns the provider adapter. It is server-only: `src/lib/adaption.ts`
imports `server-only`, and the key is read from `ADAPTION_API_KEY` at request
time. No browser code ever sees the key, and no cloud audio service is used for
voice input (that is the browser's own speech API).

## Provider contract

| Item | Value |
| --- | --- |
| Endpoint | `https://api.prod.adaptionlabs.ai/api/v1/chat/completions` |
| Auth | `Authorization: Bearer $ADAPTION_API_KEY` |
| Model | `$ADAPTION_MODEL`, documented default `glm-5.2` |
| Response format | `{ "type": "json_object" }` (OpenAI-compatible chat completions) |
| Timeout | `ADAPTION_TIMEOUT_MS`, default 15000 ms |
| Test override | `ADAPTION_API_URL` (points at the local mock provider) |

Request body sent by `proposeMenu`:

```json
{
  "model": "glm-5.2",
  "temperature": 0,
  "response_format": { "type": "json_object" },
  "messages": [
    { "role": "system", "content": "<strict patch instructions + current menu>" },
    { "role": "user", "content": "<seller note>" }
  ]
}
```

The system prompt states the current revision and every item id, name, price,
stock and sold-out flag, and requires a reply of exactly:

```json
{ "revision": 3, "changes": [{ "itemId": "lemon-rice", "pricePaise": 6500 }] }
```

with these rules: use only existing item ids, include only fields the seller
actually changes, never guess unchanged fields, integer paise, 1–20 changes,
at most one change per item, and an empty `changes` array when the note does not
map to a change.

## Output validation

The completion content is parsed as JSON (a single Markdown code fence is
tolerated), then validated twice with the shared client-safe validators:

1. `parseMenuProposal` — strict object shape, integer revision, 1–20 changes,
   only `itemId` / `pricePaise` / `stock` / `soldOut` keys, at least one changed
   field, no duplicate items, price 100–1,000,000 paise, stock 0–10,000.
2. `validateProposalAgainstMenu` — the revision must equal the current menu
   revision and every `itemId` must exist in that shop's menu.

Anything else is rejected; unknown ids can never reach the database.

## Errors

All failures throw `MenuAiUnavailableError`, which the route maps to `503` with
`{ "error": "<code>" }`:

| Code | Meaning |
| --- | --- |
| `menu_ai_unconfigured` | `ADAPTION_API_KEY` is missing |
| `menu_ai_timeout` | the request exceeded `ADAPTION_TIMEOUT_MS` |
| `menu_ai_failed` | non-2xx provider response or network failure |
| `menu_ai_invalid` | unreadable or invalid output (shape, ids, revision, bounds) |

The UI keeps the typed note and manual editing available for every one of
these.

## No write before review

`POST /api/seller/[shopSlug]/proposals` is read-only with respect to the menu.
It returns a `MenuProposal`; the dashboard owns editing and review. Only
`POST /api/seller/[shopSlug]/publish` writes, inside the `publish_menu` SQL
function, which checks ownership and the current revision under a per-shop lock.

## Evidence log (opt-in)

Set `ADAPTION_EVIDENCE_LOG` to a file name inside `outputs/` (for example
`adaption-evidence.jsonl`) to append one JSON line per **successful** validated
completion:

```json
{
  "at": "2026-02-10T06:00:00.000Z",
  "provider": "adaption",
  "completionId": "chatcmpl-...",
  "model": "glm-5.2",
  "shopSlug": "meenas-tiffin",
  "revision": 3,
  "changeCount": 2,
  "latencyMs": 812
}
```

- `completionId` and `model` are sanitised (only `A-Za-z0-9._:/-`, max 120
  chars) and the path is reduced to a base name inside `outputs/`.
- The seller note/transcript, buyer details and secrets are never written.
- Nothing is written for a failed or invalid completion, so the log cannot
  claim a provider success that did not happen.
- Disabled by default. `outputs/` is git-ignored.

## Tests

`tests/adaption.test.ts` starts a local HTTP server that imitates the endpoint
and points `ADAPTION_API_URL` at it. It verifies the request shape, bearer
header, model, `json_object`, code-fence tolerance, valid draft parsing,
unknown ids, stale revisions, unknown fields, out-of-bounds values, malformed
content, provider 500, timeout, missing key, and the evidence log (including
that rejected output writes no evidence).

## Live calls

The adapter is verified against the HTTP seam by `tests/adaption.test.ts`, and a
live `ADAPTION_API_KEY` has also been used: real completions for a fictional
bakery menu returned valid price, stock and sold-out changes, which were applied
through the normal review and publish path. The provider completion evidence
from those calls is saved locally in the opt-in log under the git-ignored
`outputs/` directory.

To repeat it, set `ADAPTION_API_KEY` (and optionally `ADAPTION_MODEL` and
`ADAPTION_EVIDENCE_LOG`), then send one note through `MenuInput`, the production
smoke script (`scripts/production-smoke.mjs`, see the README) or:

```bash
curl -sS -X POST https://api.prod.adaptionlabs.ai/api/v1/chat/completions \
  -H "Authorization: Bearer $ADAPTION_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"glm-5.2","response_format":{"type":"json_object"},"messages":[{"role":"user","content":"Lemon rice is now 65 rupees"}]}'
```

Record each call in the evidence log rather than describing a completion as
verified by hand.
