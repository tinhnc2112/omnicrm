-- Quote follow-up campaigns. Additive and idempotent.
CREATE TABLE IF NOT EXISTS "message_campaigns" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'QUOTE_FOLLOW_UP',
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "filters" JSONB,
    "cooldownOverride" BOOLEAN NOT NULL DEFAULT false,
    "totalRecipients" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "unknownCount" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "stopRequestedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "message_campaigns_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "message_campaigns_type_createdAt_idx"
    ON "message_campaigns" ("type", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "message_campaigns_status_createdAt_idx"
    ON "message_campaigns" ("status", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "message_campaign_recipients" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "pageName" TEXT NOT NULL,
    "recipientPsid" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "quoteAt" TIMESTAMP(3) NOT NULL,
    "lastCustomerAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "metaMessageId" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "message_campaign_recipients_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "message_campaign_recipients_campaignId_fkey"
        FOREIGN KEY ("campaignId") REFERENCES "message_campaigns" ("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "message_campaign_recipients_campaignId_conversationId_key"
    ON "message_campaign_recipients" ("campaignId", "conversationId");
CREATE INDEX IF NOT EXISTS "message_campaign_recipients_campaignId_status_createdAt_idx"
    ON "message_campaign_recipients" ("campaignId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "message_campaign_recipients_customerId_status_sentAt_idx"
    ON "message_campaign_recipients" ("customerId", "status", "sentAt");
CREATE INDEX IF NOT EXISTS "message_campaign_recipients_conversationId_status_sentAt_idx"
    ON "message_campaign_recipients" ("conversationId", "status", "sentAt");
