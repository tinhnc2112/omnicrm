import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { isValidEntityId } from "@/lib/securityUtils";

// Durable conversation state for the inbox UI (worker C contract):
// POST  {conversationId, tagId, active}        -> {ok, conversationId, tagId, active}
// PATCH {conversationId, isAiAgentActive}      -> {ok, conversationId, isAiAgentActive}
// Auth + CSRF origin checks run in middleware like every /api/* route.

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const conversationId = body?.conversationId;
  const tagId = body?.tagId;
  const active = body?.active;
  if (!isValidEntityId(conversationId) || !isValidEntityId(tagId) || typeof active !== "boolean") {
    return NextResponse.json({ ok: false, error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }
  const prisma = getPrisma();
  const [conv, tag] = await Promise.all([
    prisma.conversation.findUnique({ where: { id: conversationId }, select: { id: true } }),
    prisma.tag.findUnique({ where: { id: tagId }, select: { id: true } }),
  ]);
  if (!conv) return NextResponse.json({ ok: false, error: "Không tìm thấy hội thoại" }, { status: 404 });
  if (!tag) return NextResponse.json({ ok: false, error: "Không tìm thấy thẻ" }, { status: 404 });

  if (active) {
    await prisma.conversationTag.upsert({
      where: { conversationId_tagId: { conversationId, tagId } },
      create: { conversationId, tagId },
      update: {},
    });
  } else {
    await prisma.conversationTag.deleteMany({ where: { conversationId, tagId } });
  }
  // Touch updatedAt so delta poll picks the tag change up.
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date() },
  });
  return NextResponse.json({ ok: true, conversationId, tagId, active });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const conversationId = body?.conversationId;
  const isAiAgentActive = body?.isAiAgentActive;
  if (!isValidEntityId(conversationId) || typeof isAiAgentActive !== "boolean") {
    return NextResponse.json({ ok: false, error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }
  const res = await getPrisma().conversation.updateMany({
    where: { id: conversationId },
    data: { isAiAgentActive },
  });
  if (res.count === 0) {
    return NextResponse.json({ ok: false, error: "Không tìm thấy hội thoại" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, conversationId, isAiAgentActive });
}
