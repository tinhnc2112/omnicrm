#!/usr/bin/env node
// Backfill bo dem ma don (AppConfig key "order_code_counter") tu
// max(code dang so) hien co. Idempotent: chay nhieu lan chi nang bo
// dem len max(bo dem, max code), khong bao gio ha xuong, khong doi
// ma don nao. Code runtime (src/lib/orderCode.ts) tu khoi tao khi
// thieu nen script nay chi can chay truoc khi deploy de tranh quet
// bang don o don dau tien, hoac khi muon doi chieu.
//
// Dung: DATABASE_URL=... node scripts/backfill-order-code-counter.mjs
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
try {
  const rows = await prisma.$queryRaw`
    INSERT INTO app_config (key, value, "updatedAt")
    VALUES (
      'order_code_counter',
      (SELECT COALESCE(MAX(code::bigint), 0) FROM orders WHERE code ~ '^[0-9]+$')::text,
      now()
    )
    ON CONFLICT (key) DO UPDATE
      SET value = GREATEST(app_config.value::bigint, EXCLUDED.value::bigint)::text,
          "updatedAt" = now()
    RETURNING value
  `;
  console.log(`order_code_counter = ${rows[0]?.value}`);
} finally {
  await prisma.$disconnect();
}
