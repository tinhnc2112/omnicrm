-- Staff read watermark for OmniCRM's own unread badge. Distinct from
-- lastReadAt, which is the customer's read receipt ("Đã xem").
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "staffReadAt" TIMESTAMP(3);
-- Conversations already read in OmniCRM keep that state explicitly.
UPDATE "conversations"
SET "staffReadAt" = "lastMessageAt"
WHERE "unreadCount" = 0 AND "staffReadAt" IS NULL;
