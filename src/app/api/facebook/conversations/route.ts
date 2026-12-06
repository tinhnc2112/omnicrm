import { NextRequest, NextResponse, after } from "next/server";
import {
  fastSyncLatestConversations,
  getConversationsDelta,
  getConversationMessages,
  getInitialConversations,
  getOlderConversations,
  searchConversations,
  syncCommentsFromMeta,
  syncConversationsFromMeta,
} from "@/lib/realConversationsStore";
import { getFbWebhookConfig, getAllConnectedPages } from "@/lib/webhookConfig";
import { pullWorkerMessages } from "@/lib/fbWebhookPull";
import { maybeReconcileMissingAutoOrders, RECONCILE_INTERVAL_MS } from "@/lib/autoOrderFromPhone";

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
    const [config, lastSyncedAt, jobLastRun] = await Promise.all([
      getFbWebhookConfig(),
      getLastSyncedAtMs(),
      // Moc chay cuoi cua 2 tac vu nen (1 truy van) — de gate after() o
      // duoi truoc khi spawn, thay vi spawn moi lan poll roi de tac vu
      // tu no-op ben trong.
      getJobLastRunMs([
        "fb_comments_last_synced_at",
        "auto_order_reconcile_last_run_at",
      ]),
    ]);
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
        data: {
          conversations: found.conversations,
          customers: found.customers,
          messages: found.messages,
        },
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
        data: {
          conversations: older.conversations,
          customers: older.customers,
          messages: older.messages,
        },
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
    after(() => pullWorkerMessages().catch(() => {}));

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

    if (canSync && (forceSync || isStale)) {
      if (forceSync) {
        try {
          await fastSyncLatestConversations();
        } catch (syncErr) {
          console.warn("Background fast sync failed, using cached store:", syncErr);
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
    if (commentsStale) {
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
    if (reconcileStale) {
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

    return NextResponse.json({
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
      data: {
        conversations: delta.conversations,
        customers: delta.customers,
        messages: delta.messages,
      },
    });
  } catch (error: any) {
    console.error("[conversations] GET loi:", error?.message || error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

async function getLastSyncedAtMs(): Promise<number | null> {
  try {
    const { getPrisma } = await import("@/lib/prisma");
    const row = await getPrisma().appConfig.findUnique({
      where: { key: "fb_last_synced_at" },
    });
    return row?.value ? new Date(row.value).getTime() : null;
  } catch {
    return null;
  }
}

// Doc 1 lan moc chay cuoi cua cac tac vu nen (AppConfig) de route gate
// after() truoc khi spawn. Loi doc -> tra Map rong (moi tac vu coi nhu
// het han, spawn nhu cu) de khong bao gio mat tac vu vi loi doc.
async function getJobLastRunMs(keys: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  try {
    const { getPrisma } = await import("@/lib/prisma");
    const rows = await getPrisma().appConfig.findMany({
      where: { key: { in: keys } },
      select: { key: true, value: true },
    });
    for (const row of rows) {
      const ms = new Date(row.value).getTime();
      if (!Number.isNaN(ms)) out.set(row.key, ms);
    }
  } catch {
    // Giu Map rong — caller coi nhu het han.
  }
  return out;
}

export async function POST(req: NextRequest) {
  try {
    const config = await getFbWebhookConfig();
    const connectedPages = await getAllConnectedPages();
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
    const limit = Number(searchParams.get("limit")) || 60;
    const merged = await syncConversationsFromMeta(limit);
    // Dong bo binh luan luon (force, bo qua cooldown 10 phut) — nut Dong bo
    // tay phai dua ca binh luan moi ve kho.
    const commentSync = await syncCommentsFromMeta(true);
    // Sau dong bo, tra initial load moi (frontend fetch lai bang since=0).
    const delta = await getInitialConversations(100);

    return NextResponse.json({
      success: true,
      count: merged,
      commentThreads: commentSync.threads,
      commentCount: commentSync.comments,
      hasMore: delta.conversations.length >= 100,
      conversations: delta.conversations,
      messages: delta.messages,
      customers: delta.customers,
      data: {
        conversations: delta.conversations,
        customers: delta.customers,
        messages: delta.messages,
      },
      pageName: config.pageName,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không thể đồng bộ từ Facebook" },
      { status: 500 }
    );
  }
}



