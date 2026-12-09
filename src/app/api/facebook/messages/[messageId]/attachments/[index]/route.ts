import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { metaClient } from "@/lib/metaFacebookClient";
import {
  attachmentPlaceholder,
  graphAttachmentToMessageAttachment,
  isAllowedFacebookCdnUrl,
  isAudioAttachment,
  normalizeMessageAttachments,
} from "@/lib/messageAttachments";
import type { MessageAttachment } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } }
  );
}

function safeFilename(name?: string): string {
  const cleaned = (name || "tin-nhan-thoai.ogg")
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 100);
  return cleaned || "tin-nhan-thoai.ogg";
}

async function fetchAudio(url: string, req: NextRequest, method: "GET" | "HEAD") {
  if (!isAllowedFacebookCdnUrl(url)) return null;
  const range = req.headers.get("range");
  const headers: Record<string, string> = { Accept: "audio/*,*/*;q=0.8" };
  if (range && /^bytes=\d*-\d*$/.test(range.trim())) headers.Range = range.trim();
  const upstream = await fetch(url, {
    method,
    headers,
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (upstream.url && !isAllowedFacebookCdnUrl(upstream.url)) {
    await upstream.body?.cancel().catch(() => {});
    return null;
  }
  return upstream;
}

function isUsableAudioResponse(res: Response | null): boolean {
  if (!res || !(res.status === 200 || res.status === 206)) return false;
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  return !contentType || contentType.startsWith("audio/") || contentType === "application/octet-stream";
}

function streamResponse(
  upstream: Response,
  attachment: MessageAttachment,
  method: "GET" | "HEAD"
) {
  const headers = new Headers();
  const upstreamType = upstream.headers.get("content-type");
  headers.set(
    "Content-Type",
    upstreamType?.toLowerCase().startsWith("audio/")
      ? upstreamType
      : attachment.mimeType || "audio/ogg"
  );
  for (const name of ["content-length", "content-range", "accept-ranges"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has("accept-ranges")) headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Content-Disposition",
    `inline; filename="${safeFilename(attachment.name)}"`
  );
  return new NextResponse(method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    headers,
  });
}

async function refreshAttachment(
  messageId: string,
  pageId: string,
  attachments: MessageAttachment[],
  index: number
): Promise<MessageAttachment[] | null> {
  const config = await getFbWebhookConfig();
  const page = (config.connectedPages || []).find((p) => p.pageId === pageId);
  const token = page?.pageAccessToken || (config.pageId === pageId ? config.pageAccessToken : "");
  if (!token) return null;

  const full = await metaClient.getMessageById(messageId, token);
  const graphAttachments: MessageAttachment[] = Array.isArray(full?.attachments?.data)
    ? full.attachments.data
        .map((att: any) => graphAttachmentToMessageAttachment(att, messageId))
        .filter((att: MessageAttachment | null): att is MessageAttachment => Boolean(att))
    : [];
  const current = attachments[index];
  const refreshed =
    graphAttachments.find((att) => current?.id && att.id === current.id && isAudioAttachment(att)) ||
    graphAttachments.filter(isAudioAttachment)[attachments.slice(0, index + 1).filter(isAudioAttachment).length - 1] ||
    graphAttachments[index];
  if (!refreshed || !isAudioAttachment(refreshed) || !isAllowedFacebookCdnUrl(refreshed.url)) {
    return null;
  }
  const next = attachments.map((att, i) => (i === index ? refreshed : att));
  const prisma = getPrisma();
  const row = await prisma.message.findUnique({
    where: { id: messageId },
    select: { content: true },
  });
  await prisma.message.update({
    where: { id: messageId },
    data: {
      attachments: next as any,
      ...(["[Tệp đính kèm]", "[File âm thanh]", "(Tệp hoặc hình ảnh đính kèm)"].includes(
        row?.content || ""
      )
        ? { content: attachmentPlaceholder(refreshed) }
        : {}),
    },
  });
  return next;
}

async function handle(
  req: NextRequest,
  context: { params: Promise<{ messageId: string; index: string }> },
  method: "GET" | "HEAD"
) {
  try {
    const { messageId, index: indexRaw } = await context.params;
    const index = Number(indexRaw);
    if (!messageId || !Number.isInteger(index) || index < 0 || index > 20) {
      return jsonError("Đính kèm không hợp lệ.", 400);
    }
    const prisma = getPrisma();
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      select: {
        attachments: true,
        conversation: {
          select: { channel: { select: { externalId: true, type: true } } },
        },
      },
    });
    if (!message) return jsonError("Không tìm thấy tin nhắn.", 404);
    let attachments = normalizeMessageAttachments(message.attachments);
    let attachment = attachments[index];
    if (!attachment || !isAudioAttachment(attachment)) {
      return jsonError("Đính kèm này không phải tin nhắn thoại.", 404);
    }
    if (!isAllowedFacebookCdnUrl(attachment.url)) {
      return jsonError("Nguồn file thoại không được phép.", 400);
    }

    let upstream: Response | null = await fetchAudio(attachment.url, req, method).catch(() => null);
    if (!isUsableAudioResponse(upstream)) {
      await upstream?.body?.cancel().catch(() => {});
      const pageId = message.conversation.channel.externalId;
      const refreshed = await refreshAttachment(messageId, pageId, attachments, index).catch(
        () => null
      );
      if (refreshed) {
        attachments = refreshed;
        attachment = attachments[index];
        upstream = await fetchAudio(attachment.url, req, method).catch(() => null);
      }
    }
    if (!isUsableAudioResponse(upstream)) {
      if (upstream?.status === 416) return streamResponse(upstream as Response, attachment, method);
      await upstream?.body?.cancel().catch(() => {});
      return jsonError("Meta không còn trả file thoại này. Hãy thử lại sau.", 502);
    }
    return streamResponse(upstream as Response, attachment, method);
  } catch {
    return jsonError("Không tải được tin nhắn thoại.", 500);
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ messageId: string; index: string }> }
) {
  return handle(req, context, "GET");
}

export async function HEAD(
  req: NextRequest,
  context: { params: Promise<{ messageId: string; index: string }> }
) {
  return handle(req, context, "HEAD");
}
