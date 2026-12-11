ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "replyToExternalMsgId" TEXT;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "replyToContent" TEXT;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "replyToSenderName" TEXT;
