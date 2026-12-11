import { getFbWebhookConfig, saveFbWebhookConfig } from "./webhookConfig";
import {
  appendSentFacebookMessage,
  handleIncomingWebhookMessage,
  markConversationRead,
  ingestFeedCommentEvents,
  recordWebhookIngestError,
} from "./realConversationsStore";
import { getPrisma } from "./prisma";
import {
  attachmentPlaceholder,
  webhookAttachmentToMessageAttachment,
} from "./messageAttachments";
import { advanceContiguousWatermark } from "./syncReliabilityLogic.js";
import { extractReplyToMid, extractReplyToText } from "./messageReplyLogic";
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
  ok: boolean;
  incomplete: boolean;
  failed: number;
  error?: string;
  watermarkBefore?: number;
  watermarkAfter?: number;
}

let inFlight: Promise<PullResult> | null = null;
let lastPullStartedAt = 0;

export async function isWorkerPullConfigured(): Promise<boolean> {
  const cfg = await getFbWebhookConfig();
  return Boolean((cfg.fbWorkerUrl || WORKER_URL_DEFAULT) && cfg.fbWorkerPullSecret);
}

function pullFailure(error: string, extra: Partial<PullResult> = {}): PullResult {
  return {
    pulled: 0,
    added: 0,
    skipped: true,
    ok: false,
    incomplete: true,
    failed: 1,
    error,
    ...extra,
  };
}

/**
 * Keo tin moi tu Worker webhook (Cloudflare) ve roi hop nhat vao Neon.
 * Watermark fbWorkerLastPulledAt CHI tien qua cac dong hop nhat thanh
 * cong lien tuc (cu nhat truoc): dong loi/merge khong duoc/binh luan
 * loi thi dung tien moc tai do, ghi loi ben vung va bao incomplete de
 * lan keo sau thu lai dung dong do — khong nhay qua nhu truoc.
 * `force` (Dong bo tay) bo qua chan 2 giay nhung van single-flight.
 */
export function pullWorkerMessages(opts: { force?: boolean } = {}): Promise<PullResult> {
  if (inFlight) return inFlight;
  const now = Date.now();
  if (!opts.force && now - lastPullStartedAt < PULL_MIN_INTERVAL_MS) {
    return Promise.resolve({
      pulled: 0, added: 0, skipped: true, ok: false, incomplete: true,
      failed: 0, error: "min-interval",
    });
  }
  lastPullStartedAt = now;

  inFlight = (async (): Promise<PullResult> => {
    const cfg = await getFbWebhookConfig();
    const workerUrl = (cfg.fbWorkerUrl || WORKER_URL_DEFAULT).replace(/\/$/, "");
    const pullSecret = cfg.fbWorkerPullSecret || "";
    const since = cfg.fbWorkerLastPulledAt || 0;
    if (!pullSecret) {
      return pullFailure("worker-pull-not-configured", {
        watermarkBefore: since, watermarkAfter: since,
      });
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(`${workerUrl}/api/messages?since=${since}&limit=500`, {
        headers: { "x-pull-secret": pullSecret },
        signal: ctrl.signal,
      });
      if (!res.ok) {
        console.warn("[fbWorkerPull] Worker tra", res.status);
        await recordWebhookIngestError({
          kind: "worker-pull", error: `worker-http-${res.status}`,
        }).catch(() => {});
        return pullFailure(`worker-http-${res.status}`, {
          watermarkBefore: since, watermarkAfter: since,
        });
      }
      const data = (await res.json()) as { messages?: WorkerRow[] };
      const rows = (Array.isArray(data.messages) ? data.messages : [])
        .slice()
        .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));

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
      const outcomes: Array<{ createdAt: number; ok: boolean }> = [];
      const errors: string[] = [];
      for (const row of rows) {
        let ok = true;
        try {
          if (row.type === "read") {
            let watermark = 0;
            let readerId = row.sender_id || "";
            try {
              const raw = row.raw ? JSON.parse(row.raw) : null;
              if (raw?.read?.watermark) watermark = Number(raw.read.watermark) || 0;
              if (raw?.sender?.id) readerId = raw.sender.id;
            } catch {
              ok = false;
              errors.push(`read:${row.id}:raw-khong-hop-le`);
            }
            if (ok) {
              if (!readerId || !(watermark > 0) || !row.page_id) {
                ok = false;
                errors.push(`read:${row.id}:thieu-page-reader-watermark`);
              } else {
                const r = await markConversationRead({
                  pageId: row.page_id,
                  readerPsid: readerId,
                  watermark,
                });
                if (r) added++;
                else { ok = false; errors.push(`read:${row.id}:khong-ghi-duoc`); }
              }
            }
          } else if (row.type === "comment") {
            let raw: any = null;
            try {
              raw = row.raw ? JSON.parse(row.raw) : null;
            } catch {
              raw = null;
            }
            if (!raw || !row.page_id) {
              ok = false;
              errors.push(`comment:${row.id}:raw-khong-hop-le`);
            } else {
              const result = await ingestFeedCommentEvents([
                { id: row.page_id, changes: [raw] },
              ]);
              added += result.inserted;
              if (result.errors.length > 0 || result.processedCommentIds.length === 0) {
                ok = false;
                errors.push(...(result.errors.length ? result.errors : [`comment:${row.id}:chua-xu-ly`]));
              }
            }
          } else if (row.type === "message") {
            if (!row.id) {
              ok = false;
              errors.push("message:thieu-id");
            } else if (existingIds.has(row.id)) {
              ok = true; // da co trong kho: hop nhat xong tu truoc
            } else {
              const merged = await mergeWorkerRow(row, cfg);
              if (merged) {
                added++;
                existingIds.add(row.id);
              } else {
                ok = false;
                errors.push(`message:${row.id}:khong-hop-nhat-duoc`);
              }
            }
          } else {
            // Loai su kien la: khong am tham bo qua roi tien moc.
            ok = false;
            errors.push(`unknown-type:${row.type || "?"}:${row.id || "?"}`);
          }
        } catch (e: any) {
          ok = false;
          errors.push(`${row.type || "?"}:${row.id || "?"}:${String(e?.message || e).slice(0, 160)}`);
        }
        outcomes.push({ createdAt: Number(row.created_at || 0), ok });
      }

      const advance = advanceContiguousWatermark(since, outcomes);
      if (advance.watermark > since) {
        await saveFbWebhookConfig({ fbWorkerLastPulledAt: advance.watermark });
      }
      if (errors.length > 0) {
        await recordWebhookIngestError({
          kind: "worker-pull-merge",
          error: errors.slice(0, 5).join(" | "),
        }).catch(() => {});
        console.warn("[fbWorkerPull] chua hop nhat du:", errors.slice(0, 5));
      }
      if (added > 0) {
        console.log(`[fbWorkerPull] da keo ${added} tin moi tu Worker`);
      }
      return {
        pulled: rows.length,
        added,
        skipped: false,
        ok: advance.complete,
        incomplete: !advance.complete,
        failed: advance.failed,
        error: errors.length ? errors.slice(0, 5).join(" | ") : undefined,
        watermarkBefore: since,
        watermarkAfter: advance.watermark,
      };
    } catch (e: any) {
      const message = String(e?.message || e || "worker-pull-failed").slice(0, 200);
      console.warn("[fbWorkerPull] loi keo tin tu Worker:", message);
      await recordWebhookIngestError({ kind: "worker-pull", error: message }).catch(() => {});
      return pullFailure(message, { watermarkBefore: since, watermarkAfter: since });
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
  let replyTo: { externalMsgId: string; content: string } | undefined;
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
    const replyToMid = extractReplyToMid(raw?.message?.reply_to);
    if (replyToMid) {
      replyTo = {
        externalMsgId: replyToMid,
        content: extractReplyToText(raw?.message?.reply_to),
      };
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
      replyTo,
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
    replyTo,
  });
  return Boolean(r?.messageId);
}
