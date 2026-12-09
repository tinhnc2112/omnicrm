import { getFbWebhookConfig, saveFbWebhookConfig } from "./webhookConfig";
import {
  appendSentFacebookMessage,
  handleIncomingWebhookMessage,
  markConversationRead,
  ingestFeedCommentEvents,
} from "./realConversationsStore";
import { getPrisma } from "./prisma";
import {
  attachmentPlaceholder,
  webhookAttachmentToMessageAttachment,
} from "./messageAttachments";
import type { MessageAttachment } from "@/types";

const WORKER_URL_DEFAULT = "https://giavikinhmon-fb-webhook.tinhnc1.workers.dev";
const PULL_MIN_INTERVAL_MS = 2000;

export interface WorkerRow {
  id: string;
  page_id: string;
  sender_id: string;
  sender_name: string;
  type: string;
  body: string;
  created_at: number;
  raw?: string;
}

export interface PullResult {
  pulled: number;
  added: number;
  skipped: boolean;
}

let inFlight: Promise<PullResult> | null = null;
let lastPullStartedAt = 0;

export async function isWorkerPullConfigured(): Promise<boolean> {
  const cfg = await getFbWebhookConfig();
  return Boolean((cfg.fbWorkerUrl || WORKER_URL_DEFAULT) && cfg.fbWorkerPullSecret);
}

/**
 * Keo tin moi tu Worker webhook (Cloudflare) ve roi hop nhat vao Neon.
 * Worker luu san tin Meta day ve (D1) nen lan keo nay KHONG ton
 * quota Graph API — chay moi lan poll (5s) cung duoc, co chan 2s + gom
 * cum (single-flight) de khong goi chong cheo.
 * Goi ham nay kieu fire-and-forget tu route GET: tin moi se hien o lan
 * poll sau (<=5s). Loi keo khong bao gio lam hong hop thu.
 * Dedupe bang 1 query Prisma (id IN [...]), khong tai toan bo kho tin.
 */
export function pullWorkerMessages(): Promise<PullResult> {
  if (inFlight) return inFlight;
  const now = Date.now();
  if (now - lastPullStartedAt < PULL_MIN_INTERVAL_MS) {
    return Promise.resolve({ pulled: 0, added: 0, skipped: true });
  }
  lastPullStartedAt = now;

  inFlight = (async (): Promise<PullResult> => {
    const cfg = await getFbWebhookConfig();
    const workerUrl = (cfg.fbWorkerUrl || WORKER_URL_DEFAULT).replace(/\/$/, "");
    const pullSecret = cfg.fbWorkerPullSecret || "";
    if (!pullSecret) return { pulled: 0, added: 0, skipped: true };

    const since = cfg.fbWorkerLastPulledAt || 0;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(`${workerUrl}/api/messages?since=${since}&limit=500`, {
        headers: { "x-pull-secret": pullSecret },
        signal: ctrl.signal,
      });
      if (!res.ok) {
        console.warn("[fbWorkerPull] Worker tra", res.status);
        return { pulled: 0, added: 0, skipped: true };
      }
      const data = (await res.json()) as { messages?: WorkerRow[] };
      const rows = Array.isArray(data.messages) ? data.messages : [];

      // Dedupe: 1 query lay id tin da co (khong tai toan bo kho).
      const prisma = getPrisma();
      const rowIds = rows.map((r) => r.id).filter(Boolean);
      const existingIds = new Set<string>();
      if (rowIds.length > 0) {
        const found = await prisma.message.findMany({
          where: { id: { in: rowIds } },
          select: { id: true },
        });
        for (const f of found) existingIds.add(f.id);
      }

      let added = 0;
      let maxTs = since;
      for (const row of rows) {
        if (row.created_at > maxTs) maxTs = row.created_at;
        if (row.type === "read") {
          // Event khach doc tin (messaging_reads): cap nhat moc lastReadAt
          // cua hoi thoai, khong phai tin nhan nen khong dem vao "added" tin.
          let watermark = 0;
          let readerId = row.sender_id || "";
          try {
            const raw = row.raw ? JSON.parse(row.raw) : null;
            if (raw?.read?.watermark) watermark = Number(raw.read.watermark) || 0;
            if (raw?.sender?.id) readerId = raw.sender.id;
          } catch {
            // raw khong phai JSON hop le thi dung sender_id da co
          }
          if (readerId && watermark > 0) {
            const r = await markConversationRead({
              pageId: row.page_id,
              readerPsid: readerId,
              watermark,
            });
            if (r) added++;
          }
          continue;
        }
        if (row.type === "comment") {
          // Feed comment stored by the Worker: ingest that exact event
          // with the Page token (manual pull path; no global scan).
          try {
            const raw = row.raw ? JSON.parse(row.raw) : null;
            if (raw) {
              const result = await ingestFeedCommentEvents([
                { id: row.page_id, changes: [raw] },
              ]);
              added += result.inserted;
            }
          } catch {
            // Malformed raw: watermark still advances below.
          }
          continue;
        }
        if (row.type !== "message") continue;
        if (!row.id || existingIds.has(row.id)) continue;
        const ok = await mergeWorkerRow(row, cfg);
        if (ok) {
          added++;
          existingIds.add(row.id);
        }
      }
      if (maxTs > since) {
        await saveFbWebhookConfig({ fbWorkerLastPulledAt: maxTs });
      }
      if (added > 0) {
        console.log(`[fbWorkerPull] da keo ${added} tin moi tu Worker`);
      }
      return { pulled: rows.length, added, skipped: false };
    } catch (e) {
      console.warn("[fbWorkerPull] loi keo tin tu Worker:", (e as Error)?.message || e);
      return { pulled: 0, added: 0, skipped: true };
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    inFlight = null;
  });

  return inFlight;
}

/** Hop nhat 1 dong tin tu Worker vao kho. Tra ve true neu da ghi them tin moi. */
async function mergeWorkerRow(
  row: WorkerRow,
  cfg: Awaited<ReturnType<typeof getFbWebhookConfig>>
): Promise<boolean> {
  // cfg is loaded once per pull batch, not once per row.
  const pageId = row.page_id || "";
  let senderId = row.sender_id || "";
  let recipientId = "";
  const attachments: MessageAttachment[] = [];
  try {
    const raw = row.raw ? JSON.parse(row.raw) : null;
    if (raw?.sender?.id) senderId = raw.sender.id;
    if (raw?.recipient?.id) recipientId = raw.recipient.id;
    const rawAttachments = raw?.message?.attachments;
    if (Array.isArray(rawAttachments)) {
      rawAttachments.forEach((att: any, index: number) => {
        const normalized = webhookAttachmentToMessageAttachment(
          att,
          `att_${row.id}_${index}`
        );
        if (normalized) attachments.push(normalized);
      });
    }
    if (raw?.message?.sticker_id && attachments.length === 0) {
      attachments.push({
        id: `sticker_${raw.message.sticker_id}`,
        type: "STICKER",
        url: `https://graph.facebook.com/${raw.message.sticker_id}/picture`,
      });
    }
  } catch {
    // raw khong phai JSON hop le thi dung sender_id/page_id da co
  }
  if (!pageId || !senderId) return false;

  const page = (cfg.connectedPages || []).find((p) => p.pageId === pageId);
  const pageName = page?.pageName || cfg.pageName || "Fanpage Facebook";

  if (senderId === pageId) {
    // Tin do chinh Trang gui (echo): nguoi nhan moi la khach
    if (!recipientId) return false;
    const r = await appendSentFacebookMessage({
      pageId,
      pageName,
      recipientPsid: recipientId,
      messageId: row.id,
      text:
        row.body ||
        (attachments.length > 0 ? attachmentPlaceholder(attachments[0]) : "[Tệp đính kèm]"),
      attachments: attachments.length > 0 ? attachments : undefined,
      timestamp: row.created_at,
    });
    return Boolean(r?.messageId);
  }

  const r = await handleIncomingWebhookMessage({
    pageId,
    senderPsid: senderId,
    recipientId: pageId,
    messageId: row.id,
    text: row.body,
    attachments: attachments.length > 0 ? attachments : undefined,
    timestamp: row.created_at,
  });
  return Boolean(r?.messageId);
}
