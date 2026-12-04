// count-rows.cjs — Đếm số dòng từng bảng chính trên Neon (chỉ đọc, không ghi).
// CHẠY: node neon-import\run-with-env.cjs node neon-import\count-rows.cjs
"use strict";
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
(async () => {
  const names = ["conversation", "customer", "message", "order", "product", "productVariant", "stock", "channel", "warehouse", "quickReply", "postState", "appConfig", "allowedAccount"];
  for (const n of names) {
    try {
      const c = await db[n].count();
      console.log(n + ": " + c);
    } catch (e) {
      console.log(n + ": ERROR " + (e.code || e.message));
    }
  }
  await db.$disconnect();
})().catch((e) => { console.error("FAIL: " + (e.message || e)); process.exit(1); });
