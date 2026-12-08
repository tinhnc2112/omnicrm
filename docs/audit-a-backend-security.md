# Audit worker A — backend/security (08/12/2026)

Branch `audit-a-backend-security`, base `14832c7`. No push/deploy/production
data changes in this branch.

## Schema / migration to apply

`prisma/migrations/20261208210700_audit_backend_storage/migration.sql`
(additive, idempotent): creates `uploaded_files`, adds
`orders.labelPrintCount` / `orders.labelPrintedAt`. Run
`prisma generate` after applying so the client knows `uploadedFile` and
the new order fields. Label template (`spx_label_template_html`) and
avatar progress (`avatar_backfill_progress`) reuse `app_config`.

## Storage

- Uploads: Neon `uploaded_files` (Bytes + metadata + sha256 + token hash
  + expiry). Download `GET /api/upload/[id]?token=...` (7-day random
  token, range, nosniff, disposition). Upload response shape unchanged;
  `url` is now `/api/upload/<id>?token=...`.
  - Coordinator/worker C: inbox `getSafeAttachmentUrl` must also allow
    `/api/upload/` or attachment previews render as `#`.
  - Platform note: Vercel request-body limits (~4.5MB) still apply
    before this code; the 15MB/30MB app limits only bind locally.
- SPX label template: AppConfig, sanitized on save/load/fill, sandboxed
  iframes (print modal `allow-modals allow-same-origin`, settings
  preview `sandbox=""`). Legacy `data/spx_label_template.json` is read
  once and migrated.
- Print count: `Order.labelPrintCount` via
  `src/lib/spxLabelStorage.ts` (`getLabelPrintCount` /
  `recordLabelPrint`, legacy JSON seeded once).
  - Coordinator/worker B: `src/app/api/orders/[orderId]/spx-label/route.ts`
    is outside worker A ownership and still reads/writes the legacy
    files; wire it to `loadSpxLabelTemplate` + the print-count helpers.
- Avatar backfill progress: AppConfig; legacy tmp file migrated once.
- Facebook cookie: never stored. `test-cookie` verifies live and only
  records metadata + fingerprint; failures return non-ok. Legacy
  `facebook_webhook_config.json` cleanup:
  `node scripts/cleanup-legacy-secrets.mjs` (dry run), then with
  `--apply --backup-dir <dir>` after confirming the location. Not run
  against any real machine in this branch.

## APIs for worker C

- `POST /api/facebook/conversations/state {conversationId, tagId, active}`
  → `{ok:true, conversationId, tagId, active}`
- `PATCH /api/facebook/conversations/state {conversationId, isAiAgentActive}`
  → `{ok:true, conversationId, isAiAgentActive}`
- `POST /api/facebook/messages/reaction {messageId, emoji|null}`
  → `{ok:true, messageId, reactions, metaSent:false, scope:"internal"}`.
  Meta's Send API cannot react as the Page, so reactions are internal
  state only. Send `emoji:null` to clear the agent's own reaction.

## Performance (query/call counts, by construction + unit tests)

- Poll: config cached 5s (single-flight, invalidated on write); gate
  timestamps 2 queries → 1; `getAllConnectedPages` reuses cached config.
- Send: config/channel 2 queries → 0–1 cached; `take_thread_control`
  every send → cached 10 min/thread, invalidated + retried once on
  thread-control errors; sent-message persist uses id-only lookup and
  parallel message/conversation writes. `Server-Timing` header on
  middleware, poll and send; `OMNICRM_TIMING_LOG=1` logs stage durations
  (never content/phone/token).
- Session: revocation DB check cached 5s per token hash (logout
  invalidates locally; other instances lag ≤5s).
- Batch profiles: per-item conversation+customer queries → 2–3 batched
  queries + one transaction; totals via `count()`.

## Tests

`node --test scripts/audit-backend.test.mjs` — 12 passing (validation,
magic bytes, range, sanitize, caches, reaction semantics, await wiring).
Typecheck (borrowed integration `node_modules`, removed afterwards):
94 errors remain repo-wide, none in worker A files except 8 pre-existing
in `realConversationsStore.ts`; the rest are orders/SPX/store files
owned by other workers. Re-run after `prisma generate` on merge.
