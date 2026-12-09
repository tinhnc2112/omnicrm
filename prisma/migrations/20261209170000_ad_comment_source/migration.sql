-- Ad/dark-post comment source metadata on conversations.
-- Additive and idempotent; old rows keep NULL and map to comment/message.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "sourceKind" TEXT;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "adNames" JSONB;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "campaignNames" JSONB;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "adAccountIds" JSONB;
