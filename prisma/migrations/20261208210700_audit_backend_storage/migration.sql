-- Audit backend/security 08/12/2026 (worker A). Additive only:
-- no drops, no data rewrites. Safe to run more than once.

-- Uploaded files move from public/uploads (ephemeral on Vercel) into Neon.
CREATE TABLE IF NOT EXISTS "uploaded_files" (
    "id" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "accessTokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastAccessedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "uploaded_files_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uploaded_files_accessTokenHash_key"
    ON "uploaded_files" ("accessTokenHash");
CREATE INDEX IF NOT EXISTS "uploaded_files_expiresAt_idx"
    ON "uploaded_files" ("expiresAt");
CREATE INDEX IF NOT EXISTS "uploaded_files_sha256_idx"
    ON "uploaded_files" ("sha256");

-- SPX label print count moves from data/spx_label_print_counts.json.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "labelPrintCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "labelPrintedAt" TIMESTAMP(3);

-- Label template + avatar backfill progress live in app_config
-- (keys spx_label_template_html / avatar_backfill_progress); the table
-- already exists, no DDL needed. Legacy files are read once as fallback
-- and migrated by the app; nothing is deleted by this migration.


-- Order code counter: O(1) allocation instead of scanning every code.
-- Idempotent and never lowers an existing counter.
INSERT INTO "app_config" ("key", "value", "updatedAt")
VALUES (
  'order_code_counter',
  (SELECT COALESCE(MAX(code::bigint), 0) FROM "orders" WHERE code ~ '^[0-9]+$')::text,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO UPDATE
SET "value" = GREATEST("app_config"."value"::bigint, EXCLUDED."value"::bigint)::text,
    "updatedAt" = CURRENT_TIMESTAMP;

-- Indexes for server-side order pagination/filtering and duplicate lookup.
CREATE INDEX IF NOT EXISTS "orders_status_customerId_idx"
    ON "orders" ("status", "customerId");
CREATE INDEX IF NOT EXISTS "orders_status_customerPhone_idx"
    ON "orders" ("status", "customerPhone");
CREATE INDEX IF NOT EXISTS "orders_createdAt_id_idx"
    ON "orders" ("createdAt" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "orders_channelId_createdAt_idx"
    ON "orders" ("channelId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "orders_warehouseId_createdAt_idx"
    ON "orders" ("warehouseId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "order_items_orderId_idx"
    ON "order_items" ("orderId");
CREATE INDEX IF NOT EXISTS "order_items_productId_idx"
    ON "order_items" ("productId");
