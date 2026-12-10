import { NextRequest, NextResponse, after } from "next/server";
import {
  fastSyncLatestConversations,
  getConversationsDelta,
  getConversationMessages,
  getInitialConversations,
  getOlderConversations,
  searchConversations,
  syncCommentsFromMeta,
  syncConversationsFromMetaDetailed,
  syncManualConversationsChunk,
} from "@/lib/realConversationsStore";
import { getFbWebhookConfig, getAppConfigValues } from "@/lib/webhookConfig";
import { RequestTiming } from "@/lib/timing";
import { pullWorkerMessages } from "@/lib/fbWebhookPull";
import { maybeReconcileMissingAutoOrders, reconcileMissingAutoOrders, RECONCILE_INTERVAL_MS } from "@/lib/autoOrderFromPhone";
import { AUTO_SYNC_ENABLED } from "@/lib/autoSyncConfig";
import { refreshSpxTrackingManual } from "@/lib/spxTrackingRefresh";

export const maxDuration = 300;

// Full manual synchronization used by the explicit "Đồng bộ" button and
// by ?sync=true. This remains available while AUTO_SYNC_ENABLED is false.
async function runManualSync(limit = 100) {
  const startedAt = Date.now();
  const workerPull = await pullWorkerMessages().catch((err) => {
    console.warn("[manual-sync] Worker pull failed:", err);
    return { pulled: 0, added: 0, skipped: true, error: "worker_pull_failed" };
  });
  // Hoi thoai la uu tien so 1 va co bao cao chi tiet: loi/chua du phai
  // bao ro ra giao dien, khong am tham tra thanh cong (10/12: timeout
  // 300s giua chung, tin chieu/toi khong ve ma van bao da dong bo).
  const conversationSync = await syncConversationsFromMetaDetailed(limit).catch((err) => {
    console.warn("[manual-sync] conversation sync failed:", err);
    return {
      scanned: 0,
      merged: 0,
      skippedUnchanged: 0,
      failed: 1,
      incomplete: true,
      errors: [String(err?.message || err || "conversation-sync-failed").slice(0, 200)],
      startedAt: new Date(startedAt).toISOString(),
      finishedAt: new Date().toISOString(),
    };
  });
  const merged = conversationSync.scanned;
  // Ngan sach tong ~240s (gioi han ham 300s): het ngan sach thi bo qua
  // binh luan/SPX o luot nay va bao ro, thay vi timeout mat ca luot.
  const elapsed = () => Date.now() - startedAt;
  const commentSync = elapsed() < 180000
    ? await syncCommentsFromMeta(true)
    : { threads: 0, comments: 0, newAdComments: 0, adPosts: 0, ads: null, warnings: ["Bỏ qua bình luận ở lượt này để tránh quá thời gian; bấm Đồng bộ lại."], error: null, pages: [] } as any;
  const reconcile = await reconcileMissingAutoOrders().catch((err) => {
    console.warn("[manual-sync] reconcile failed:", err);
    return { created: 0, scanned: 0, scannedTruncated: false, error: "reconcile_failed" };
  });
  const spxTracking = elapsed() < 210000
    ? await refreshSpxTrackingManual().catch((err) => {
        console.warn("[manual-sync] SPX tracking refresh failed:", err);
        return {
          ok: false,
          skipped: false,
          reason: "error",
          stale: true,
          lastAttemptAt: null,
          lastSuccessAt: null,
          lastError: String(err?.message || err),
        };
      })
    : { ok: false, skipped: true, reason: "time-budget", stale: true, lastAttemptAt: null, lastSuccessAt: null, lastError: null } as any;
  const syncWarnings: string[] = [];
  if (conversationSync.incomplete) {
    syncWarnings.push(
      `Hội thoại chưa đồng bộ đủ (quét ${conversationSync.scanned}, cập nhật ${conversationSync.merged}, lỗi ${conversationSync.failed}). Bấm Đồng bộ lại.`
    );
  }
  if ((commentSync as any).warnings?.length) syncWarnings.push(...(commentSync as any).warnings);
  return { workerPull, merged, conversationSync, commentSync, reconcile, spxTracking, syncWarnings };
}

// GET /api/facebook/conversations
// - ?poll=true&since=<ms>&limit=50 : poll delta — chi tra hoi thoai/tin
//   doi sau moc since (vai KB/lan khi khong co thay doi). Khong co since
//   (lan dau) -> tra 100 hoi thoai moi nhat + tin cua hoi thoai moi nhat.
// - ?before=<ms>&limit=60 : tai them hoi thoai cu hon moc `before`
//   (theo lastMessageAt desc) — dung khi cuon xuong cuoi danh sach.
// - ?conversationId=<id> : tin cua 1 hoi thoai (100 tin moi nhat) — dung
//   khi bam mo hoi thoai chua tai tin.
// - ?sync=true : dong bo Graph truoc roi tra delta/initial.
export async function GET(req: NextRequest) {
  try {
    // Chay song song + tai dung danh sach trang trong config (truoc day
    // goi getAllConnectedPages rieng — trung voi truy van channel trong
    // getFbWebhookConfig — va publicConnectedPages o cuoi ham goi lai
    // lan 3; moi lan deu phai doi 1 ket noi pool Neon chi co 5 ket noi).
    const timing = new RequestTiming();
    // Config is cached (5s) in webhookConfig; the three gate timestamps
    // come back in ONE AppConfig query instead of two separate ones.
    const [config, gateValues] = await Promise.all([
      getFbWebhookConfig(),
      getAppConfigValues([
        "fb_last_synced_at",
        "fb_comments_last_synced_at",
        "auto_order_reconcile_last_run_at",
      ]).catch(() => ({}) as Record<string, string>),
    ]);
    timing.mark("config");
    const lastSyncedAt = gateValues.fb_last_synced_at
      ? new Date(gateValues.fb_last_synced_at).getTime() || null
      : null;
    const jobLastRun = new Map<string, number>();
    for (const key of ["fb_comments_last_synced_at", "auto_order_reconcile_last_run_at"]) {
      const ms = gateValues[key] ? new Date(gateValues[key]).getTime() : NaN;
      if (!Number.isNaN(ms)) jobLastRun.set(key, ms);
    }
    const connectedPages = config.connectedPages || [];
    const { searchParams } = new URL(req.url);
    const forceSync = searchParams.get("sync") === "true";
    const isAutoPoll = searchParams.get("poll") === "true";
    const sinceParam = searchParams.get("since");
    const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit")) || 50));
    const conversationId = searchParams.get("conversationId") || "";

    const hasToken = Boolean((config.pageAccessToken && config.pageId) || connectedPages.length > 0);

    // Lay tin cua 1 hoi thoai rieng (khong phu thuoc poll).
    if (conversationId) {
      const messages = await getConversationMessages(conversationId, 100);
      return NextResponse.json({
        success: true,
        serverTime: Date.now(),
        conversationId,
        messages: { [conversationId]: messages },
      });
    }

    // Tim kiem hoi thoai tren server (?search=<chuoi>): tim theo ten/SDT
    // khach, doan tin cuoi, hoac SDT trong tin nhan — dung khi o tim
    // kiem o Hop thu khong thay vi hoi thoai chua duoc tai (initial load
    // chi top 100). Chi doc, khong kich hoat dong bo.
    const searchParam = (searchParams.get("search") || "").trim();
    if (searchParam) {
      const found = await searchConversations(searchParam, 50);
      return NextResponse.json({
        success: true,
        serverTime: found.serverTime,
        conversations: found.conversations,
        messages: found.messages,
        customers: found.customers,
        deletedConversationIds: [],
        hasMore: false,
      });
    }

    // Tai them hoi thoai cu hon moc `before` (cuon xuong cuoi danh sach).
    // Khong phu thuoc poll/sync — chi doc Neon theo lastMessageAt.
    const beforeParam = searchParams.get("before");
    const beforeMs = beforeParam ? Number(beforeParam) || 0 : 0;
    const beforeIdParam = searchParams.get("beforeId") || "";
    if (beforeMs > 0) {
      const older = await getOlderConversations(beforeMs, limit, beforeIdParam);
      return NextResponse.json({
        success: true,
        serverTime: older.serverTime,
        conversations: older.conversations,
        messages: older.messages,
        customers: older.customers,
        deletedConversationIds: [],
        hasMore: older.conversations.length >= limit,
      });
    }

    // Keo tin moi tu Worker webhook (Cloudflare D1): khong ton quota Graph
    // API. Chay nen, khong chan tra du lieu — tin moi se hien o lan poll
    // sau (<=5s). Loi keo khong bao gio lam hong hop thu.
    // (Worker vua day thang tin khach gui ve app qua /api/webhooks/facebook
    // de xu ly realtime; D1 van luu de backup — duong keo nay bat tin nao
    // day thang bi sot.)
    // Dung after() thay vi fire-and-forget: tren serverless Vercel, ham
    // co the bi dong bang ngay sau khi tra response, giet tac vu nen
    // dang chay do (tin moi khong ve kho du frontend da goi poll — dung
    // vu Dieu Tram 05/12: tin 20:22 chi ve sau khi anh bam Dong bo tay).
    if (AUTO_SYNC_ENABLED) {
      after(() => pullWorkerMessages().catch(() => {}));
    }

    // Quet Graph API theo moc thoi gian (watermark) lam luoi an toan —
    // chay toi da 1 lan moi POLL_SYNC_COOLDOWN_MS (15 phut) nho moc
    // fb_last_synced_at. Webhook day thang ve app lo phan realtime roi
    // nen poll chi can chay thua de bat tin nao day thang bi sot (ke ca
    // tin co SDT: moi lan quet hop nhat MOI hoi thoai co tin moi ke tu
    // lan truoc, khong chi top-5, nho moc fb_poll_watermark_<pageId>,
    // va hook tu tao don chay cho moi SDT tim thay). Tin moi ve kho se
    // hien o lan poll delta sau (<=5s, nho lookback 15 phut cua
    // getConversationsDelta). Dong bo tay (sync=true) thi doi xong de
    // tra du lieu moi; poll tu dong thi chay nen khong chan response.
    const POLL_SYNC_COOLDOWN_MS = 15 * 60 * 1000;
    const isStale = !lastSyncedAt || Date.now() - lastSyncedAt > POLL_SYNC_COOLDOWN_MS;
    const canSync = (config.pageAccessToken && config.pageId) || connectedPages.length > 0;

    if (canSync && (forceSync || (AUTO_SYNC_ENABLED && isStale))) {
      if (forceSync) {
        try {
          await syncManualConversationsChunk(true);
        } catch (syncErr) {
          console.warn("Manual sync failed, using cached store:", syncErr);
        }
      } else {
        // after(): dam bao dong bo nen chay xong sau khi tra response,
        // thay vi bi dong bang cung ham serverless (xem ghi chu o tren).
        after(() =>
          fastSyncLatestConversations().catch((syncErr) =>
            console.warn("Background fast sync failed, using cached store:", syncErr)
          )
        );
      }
    }
    // Gate tac vu nen O ROUTE (moc da doc 1 lan o dau ham): chi spawn
    // after() khi cooldown that su het — thay vi spawn moi lan poll (5s)
    // roi de tac vu tu no-op ben trong (moi lan van ton 1 ket noi Neon +
    // 1 cuoc goi HTTP, va after() giu invocation mo). Tac vu ben trong
    // van giu cooldown + chong chay chong cua no, nen 2 poll song song
    // cung thay het han cung khong chay trung. Keo D1 o tren giu nhu cu:
    // no khong co moc last-run trong DB (chi chan 2s + single-flight
    // trong tien trinh) va phai chay moi lan poll de tin realtime ve kip.
    // (COMMENTS_SYNC_COOLDOWN_MS = 10 phut — mirror hang so rieng trong
    // src/lib/realConversationsStore.ts; RECONCILE_INTERVAL_MS = 15 phut
    // import tu src/lib/autoOrderFromPhone.ts.)
    const COMMENTS_SYNC_COOLDOWN_MS = 10 * 60 * 1000;
    const nowMs = Date.now();
    const commentsStale =
      nowMs - (jobLastRun.get("fb_comments_last_synced_at") ?? 0) >
      COMMENTS_SYNC_COOLDOWN_MS;
    const reconcileStale =
      nowMs - (jobLastRun.get("auto_order_reconcile_last_run_at") ?? 0) >
      RECONCILE_INTERVAL_MS;

    // Dong bo binh luan nhe (chi khi cooldown rieng 10 phut troi qua):
    // chay nen, khong chan response poll; tin moi se ve o lan poll sau.
    if (AUTO_SYNC_ENABLED && commentsStale) {
      after(() =>
        syncCommentsFromMeta(false).catch((e) =>
          console.warn("Background comment sync failed:", e)
        )
      );
    }

    // Quet lai tu tao don (safety net): neu co tin khach 48h qua co SDT
    // ma chua co don mo thi tao bu. Toi da 1 lan moi 15 phut (moc
    // auto_order_reconcile_last_run_at), chay nen khong chan response
    // poll; chay lai an toan (khong tao trung nho lop chong trung).
    if (AUTO_SYNC_ENABLED && reconcileStale) {
      after(() =>
        maybeReconcileMissingAutoOrders().catch((e) =>
          console.warn("[auto-order] quet lai (poll) loi:", e)
        )
      );
    }

    const sinceMs = sinceParam ? Number(sinceParam) || 0 : 0;
    const isDelta = isAutoPoll && sinceMs > 0;
    // Pool Neon chi co 5 ket noi: luc ban, doc co the chet P2024.
    // Thu lai 1 lan sau 500ms thay vi tra 500 ngay (frontend giu
    // danh sach cu, nhung doc thanh cong thi hien du lieu luon).
    let delta;
    try {
      delta = isDelta
        ? await getConversationsDelta(sinceMs, limit)
        : await getInitialConversations(100);
    } catch (readErr: any) {
      console.error("[conversations] doc loi, thu lai 1 lan:", readErr?.message || readErr);
      await new Promise((r) => setTimeout(r, 500));
      delta = isDelta
        ? await getConversationsDelta(sinceMs, limit)
        : await getInitialConversations(100);
    }

    timing.mark("delta");
    timing.log("conversations-poll");
    const res = NextResponse.json({
      success: true,
      hasToken,
      serverTime: delta.serverTime,
      pageInfo: config.pageId
        ? {
            id: config.pageId,
            name: config.pageName,
            avatar: config.pageAvatar,
          }
        : null,
      // Dung lai danh sach trang trong config (khong truy van lai DB).
      connectedPages: (config.connectedPages || []).map((p) => ({
        pageId: p.pageId,
        pageName: p.pageName,
        pageAvatar: p.pageAvatar || "",
        connectedAt: p.connectedAt || "",
        isActive: p.isActive,
      })),
      // Shape moi (delta): conversations/messages/customers chi phan doi.
      // Giu them `data` dang cu (initial load) de component cu van doc duoc.
      conversations: delta.conversations,
      messages: delta.messages,
      customers: delta.customers,
      deletedConversationIds: delta.deletedConversationIds,
      // Chi co y nghia o initial load (delta khong doi so hoi thoai cu).
      hasMore: isDelta ? undefined : delta.conversations.length >= 100,
    });
    res.headers.set("Server-Timing", timing.header());
    return res;
  } catch (error: any) {
    console.error("[conversations] GET loi:", error?.message || error);
    return NextResponse.json({ success: false, error: "Không tải được hội thoại" }, { status: 500 });
  }
}


export async function POST(req: NextRequest) {
  try {
    const config = await getFbWebhookConfig();
    const connectedPages = config.connectedPages || [];
    const canSync =
      (config.pageAccessToken && config.pageId) || connectedPages.length > 0;

    if (!canSync) {
      return NextResponse.json(
        {
          success: false,
          error: "Chưa cấu hình Page Access Token hoặc Page ID. Vui lòng vào Cài đặt để kết nối Fanpage trước.",
        },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(req.url);
    const limit = Number(searchParams.get("limit")) || 100;
    // Dong bo chia lo (10/12 toi): moi request chi lam 1 lo ngan
    // (hoi thoai 40 giay / binh luan / reconcile / SPX rieng tung
    // request), giao dien tu goi lo tiep theo trong cung 1 lan bam.
    // Vercel cat 1 request cung khong mat tien trinh da luu trong DB.
    const phase = searchParams.get("phase") || "";
    if (phase) {
      if (phase === "worker") {
        const workerPull = await pullWorkerMessages().catch((err) => {
          console.warn("[manual-sync] Worker pull failed:", err);
          return { pulled: 0, added: 0, skipped: true, error: "worker_pull_failed" };
        });
        return NextResponse.json({ success: true, phase, done: true, workerPull });
      }
      if (phase === "conversations") {
        const conversationSync = await syncManualConversationsChunk(
          searchParams.get("reset") === "1"
        );
        return NextResponse.json({
          success: true,
          phase,
          done: conversationSync.done,
          busy: Boolean(conversationSync.busy),
          conversationSync,
          syncComplete: conversationSync.done && !conversationSync.incomplete,
          syncWarnings: conversationSync.done && conversationSync.incomplete
            ? [`Hội thoại chưa đồng bộ đủ (quét ${conversationSync.scanned}, cập nhật ${conversationSync.merged}, lỗi ${conversationSync.failed}). Bấm Đồng bộ lại.`]
            : [],
        });
      }
      if (phase === "comments") {
        const commentSync = await syncCommentsFromMeta(true);
        return NextResponse.json({
          success: true, phase, done: true,
          commentThreads: commentSync.threads,
          commentCount: commentSync.comments,
          newAdComments: commentSync.newAdComments,
          adPosts: commentSync.adPosts,
          ads: commentSync.ads,
          commentWarnings: commentSync.warnings,
          commentError: commentSync.error || null,
          commentPages: commentSync.pages,
        });
      }
      if (phase === "reconcile") {
        const reconcile = await reconcileMissingAutoOrders().catch((err) => {
          console.warn("[manual-sync] reconcile failed:", err);
          return { created: 0, scanned: 0, scannedTruncated: false, error: "reconcile_failed" };
        });
        return NextResponse.json({ success: true, phase, done: true, reconcile });
      }
      if (phase === "spx") {
        const spxTracking = await refreshSpxTrackingManual().catch((err) => {
          console.warn("[manual-sync] SPX tracking refresh failed:", err);
          return { ok: false, skipped: false, reason: "error", stale: true, lastAttemptAt: null, lastSuccessAt: null, lastError: String(err?.message || err) };
        });
        return NextResponse.json({ success: true, phase, done: true, spxTracking });
      }
      return NextResponse.json({ success: false, error: "phase không hợp lệ" }, { status: 400 });
    }
    // Manual sync is intentionally complete even while automatic sync is
    // off: Worker/D1 pull, Graph conversations, comments, then reconcile
    // phone-number orders.
    const { workerPull, merged, conversationSync, commentSync, reconcile, spxTracking, syncWarnings } = await runManualSync(limit);
    // Sau dong bo, tra initial load moi (frontend fetch lai bang since=0).
    const delta = await getInitialConversations(100);

    return NextResponse.json({
      success: !(conversationSync.scanned === 0 && conversationSync.failed > 0),
      error: conversationSync.scanned === 0 && conversationSync.failed > 0 ? "Không đồng bộ được hội thoại từ Facebook. Bấm Đồng bộ lại." : undefined,
      count: merged,
      conversationSync,
      syncComplete: !conversationSync.incomplete,
      syncWarnings,
      commentThreads: commentSync.threads,
      commentCount: commentSync.comments,
      newAdComments: commentSync.newAdComments,
      adPosts: commentSync.adPosts,
      ads: commentSync.ads,
      commentWarnings: commentSync.warnings,
      commentError: commentSync.error || null,
      commentPages: commentSync.pages,
      workerPull,
      reconcileCreated: reconcile.created,
      spxTracking,
      autoSyncEnabled: AUTO_SYNC_ENABLED,
      hasMore: delta.conversations.length >= 100,
      conversations: delta.conversations,
      messages: delta.messages,
      customers: delta.customers,
      pageName: config.pageName,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không thể đồng bộ từ Facebook" },
      { status: 500 }
    );
  }
}



