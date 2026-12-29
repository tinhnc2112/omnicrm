ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "commenterExternalId" TEXT;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "commentRootId" TEXT;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "senderExternalId" TEXT;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "commentParentId" TEXT;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "commentRootId" TEXT;
CREATE INDEX IF NOT EXISTS "messages_commentRootId_idx" ON "messages"("commentRootId");
CREATE INDEX IF NOT EXISTS "conversations_commenterExternalId_idx" ON "conversations"("commenterExternalId");
