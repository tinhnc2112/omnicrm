import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import {
  applyOwnReaction,
  isAllowedReactionEmoji,
  isValidEntityId,
} from "@/lib/securityUtils";

// POST {messageId, emoji: string|null} -> {ok, messageId, reactions}
// Sets/clears the agent's own reaction in Message.reactions.
// Meta's Send API has no endpoint for a Page to react to a user message
// (reactions only arrive via webhook), so this is internal-only state —
// metaSent:false is explicit; we never claim it reached Meta.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const messageId = body?.messageId;
  const emoji = body?.emoji;
  if (!isValidEntityId(messageId) || (emoji !== null && !isAllowedReactionEmoji(emoji))) {
    return NextResponse.json({ ok: false, error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }
  const prisma = getPrisma();
  // UI message ids may be the internal id or Meta's externalMsgId.
  const message = await prisma.message.findFirst({
    where: { OR: [{ id: messageId }, { externalMsgId: messageId }] },
    select: { id: true, reactions: true, conversationId: true },
  });
  if (!message) {
    return NextResponse.json({ ok: false, error: "Không tìm thấy tin nhắn" }, { status: 404 });
  }
  const reactions = applyOwnReaction(message.reactions, emoji);
  await prisma.message.update({
    where: { id: message.id },
    data: { reactions: reactions.length > 0 ? (reactions as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
  });
  // Touch the conversation so delta poll refreshes the thread.
  await prisma.conversation
    .update({ where: { id: message.conversationId }, data: { updatedAt: new Date() } })
    .catch(() => {});
  return NextResponse.json({
    ok: true,
    messageId,
    reactions,
    metaSent: false,
    scope: "internal",
  });
}
