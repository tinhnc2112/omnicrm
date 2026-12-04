// Prisma client singleton (lazy) — GĐ2 Neon.
// Chi khoi tao khi goi getPrisma() lan dau, de `next build` khong no khi
// chua co DATABASE_URL. Cache tren globalThis de dev server (hot reload)
// khong tao nhieu client (het connection Neon).
// Dung connection string POOLER trong DATABASE_URL (da co trong .env.local).
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  __omnicrmPrisma?: PrismaClient;
};

export function getPrisma(): PrismaClient {
  if (globalForPrisma.__omnicrmPrisma) return globalForPrisma.__omnicrmPrisma;
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL chua duoc cau hinh (thieu trong .env.local). Chay wire-db-url.cjs de ghi DATABASE_URL vao .env.local."
    );
  }
  const client = new PrismaClient();
  globalForPrisma.__omnicrmPrisma = client;
  return client;
}

export default getPrisma;
