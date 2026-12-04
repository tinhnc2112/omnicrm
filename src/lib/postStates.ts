// Trang thai rieng cua tung bai viet — GĐ2 Neon (Prisma, bang PostState).
// Chu de gan tay, danh dau "bo qua binh luan", thoi diem an tat ca binh luan.
// KHONG goi Meta, KHONG doi du lieu Facebook.
import { getPrisma } from "./prisma";

export interface PostState {
  topic?: string;
  ignored?: boolean;
  commentsHiddenAt?: string;
}

export type PostStates = Record<string, PostState>;

export async function getPostStates(): Promise<PostStates> {
  const prisma = getPrisma();
  const rows = await prisma.postState.findMany();
  const out: PostStates = {};
  for (const r of rows) {
    out[r.postId] = {
      topic: r.topic || undefined,
      ignored: r.ignored || undefined,
      commentsHiddenAt: r.commentsHiddenAt
        ? r.commentsHiddenAt instanceof Date
          ? r.commentsHiddenAt.toISOString()
          : String(r.commentsHiddenAt)
        : undefined,
    };
  }
  return out;
}

export async function setPostState(
  postId: string,
  patch: Partial<PostState>
): Promise<PostState> {
  const prisma = getPrisma();
  const existing = await prisma.postState.findUnique({
    where: { postId },
  });
  const next: PostState = {
    topic: existing?.topic || undefined,
    ignored: existing?.ignored || undefined,
    commentsHiddenAt: existing?.commentsHiddenAt
      ? existing.commentsHiddenAt instanceof Date
        ? existing.commentsHiddenAt.toISOString()
        : String(existing.commentsHiddenAt)
      : undefined,
  };
  if (patch.topic !== undefined) {
    if (patch.topic === "") delete next.topic;
    else next.topic = patch.topic;
  }
  if (patch.ignored !== undefined) {
    if (patch.ignored === false) delete next.ignored;
    else next.ignored = true;
  }
  if (patch.commentsHiddenAt !== undefined) {
    next.commentsHiddenAt = patch.commentsHiddenAt;
  }
  await prisma.postState.upsert({
    where: { postId },
    create: {
      postId,
      topic: next.topic || null,
      ignored: !!next.ignored,
      commentsHiddenAt: next.commentsHiddenAt ? new Date(next.commentsHiddenAt) : null,
    },
    update: {
      topic: next.topic || null,
      ignored: !!next.ignored,
      commentsHiddenAt: next.commentsHiddenAt ? new Date(next.commentsHiddenAt) : null,
    },
  });
  return next;
}
