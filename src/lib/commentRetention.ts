import { getPrisma } from "@/lib/prisma";

// Anh chot 29/12/2026: binh luan chi luu khoang 1 tuan roi xoa khoi
// database, chi giu binh luan moi. Xoa hoi thoai + tin binh luan qua
// 7 ngay; GIU ho so khach/SDT va don hang da tao tu binh luan.
// Chi cham hoi thoai sourceKind binh luan, khong dung Messenger/Zalo.
export const COMMENT_RETENTION_DAYS = 7;
const COMMENT_SOURCE_KINDS = ["comment", "ad_comment", "dark_post_comment"];
const LAST_RUN_KEY = "comment_retention_last_run_at";
const MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

export async function deleteExpiredCommentConversations(
  now: Date = new Date()
): Promise<{ deletedConversations: number; cutoff: string }> {
  const prisma = getPrisma();
  const cutoff = new Date(now.getTime() - COMMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result = await prisma.conversation.deleteMany({
    where: {
      sourceKind: { in: COMMENT_SOURCE_KINDS },
      lastMessageAt: { lt: cutoff },
    },
  });
  return { deletedConversations: result.count, cutoff: cutoff.toISOString() };
}

// Goi nen tu duong tai Hop thu, gian cach toi thieu 6 gio/lan qua
// AppConfig de khong quet database lien tuc. Loi thi bo qua, lan sau
// thu lai; khong chan viec tai Hop thu.
export async function maybeDeleteExpiredComments(): Promise<void> {
  try {
    const prisma = getPrisma();
    const row = await prisma.appConfig.findUnique({ where: { key: LAST_RUN_KEY } });
    const last = row?.value ? new Date(row.value).getTime() : NaN;
    if (!Number.isNaN(last) && Date.now() - last < MIN_INTERVAL_MS) return;
    const nowIso = new Date().toISOString();
    await prisma.appConfig.upsert({
      where: { key: LAST_RUN_KEY },
      create: { key: LAST_RUN_KEY, value: nowIso },
      update: { value: nowIso },
    });
    await deleteExpiredCommentConversations();
  } catch {
    // Retention loi khong duoc lam hong Hop thu.
  }
}
