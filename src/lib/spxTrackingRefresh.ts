import { randomUUID } from "crypto";
import { getPrisma } from "@/lib/prisma";
import {
  spxCookieTrackOrder,
  spxCookieListRecentOrders,
  SpxCookieNotConfiguredError,
  SpxCookieSessionExpiredError,
} from "@/lib/spxCookieClient";
import {
  findSpxListMatchResult,
  parseSpxCreateClaim,
  SPX_CREATE_CLAIM_STALE_MS,
  ORDER_PUSHABLE_STATUSES,
} from "@/lib/orderApi";
import { mergeSpxMutualCheckMarker } from "@/lib/spxMutualCheck";
import { mergeSpxPartialDeliveryMarker } from "@/lib/spxPartialDelivery";
import { resolveSpxOrderStatus, spxIndicatesCancelled, spxIndicatesPartialReturn } from "@/lib/spxOrderStatus";
import { syncSpxConversationEvents } from "@/lib/spxConversationEvents";
import { isReturnStatus, recordCustomerReturnHistory, removeFalsePartialReturnHistory } from "@/lib/customerReturnHistory";

// Lam moi hanh trinh SPX dung chung cho cron ngay va nhip dong bo 5 phut.
// Su kien hoi thoai duoc ghi bang id xac dinh theo ma van don + loai moc,
// nen chay lai khong tao trung the thong bao.

const MAX_ORDERS = 100;
const CONCURRENCY = 5;
const MIN_START_GAP_MS = 200;
const AUTO_MIN_INTERVAL_MS = 10 * 60 * 1000;
const AUTO_STALE_MS = 20 * 60 * 1000;
const LEASE_MS = 3 * 60 * 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SpxTrackingRefreshResult {
  checkedAt: string;
  total: number;
  refreshed: number;
  failed: number;
  deliveredCount: number;
  returnedCount: number;
  shippedCount: number;
  conversationEventsCreated: number;
  conversationEventsUpdated: number;
  conversationEventsUnchanged: number;
  conversationEventsUnlinked: number;
  legacyConversationEvents: any;
  cookieExpired: boolean;
  adoptedUncertainCount?: number;
  error: string | null;
  results: any[];
}

export interface SpxTrackingAutoRefreshResult {
  ok: boolean;
  skipped: boolean;
  reason?: string;
  stale: boolean;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string;
  refresh?: Omit<SpxTrackingRefreshResult, "results">;
}

async function setCfg(prisma: any, key: string, value: string) {
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}


/**
 * Don day SPX gap ket qua chua ro (timeout/mat ket noi sau khi gui yeu
 * cau tao) khong duoc de ket o trang thai NEW mai: moi lan Dong bo doi
 * chieu danh sach don SPX, van don duy nhat khop SDT + COD + moc claim
 * thi tu gan vao don. Mo ho/khong thay thi giu nguyen claim, khong tao
 * lai de tranh trung COD. Ca 0129 (15/12/2026): SPX da co van don
 * nhung app khong biet, anh phai len don tay tren spx.vn.
 */
async function reconcileUncertainSpxCreates(prisma: any): Promise<number> {
  const pending = await prisma.order.findMany({
    where: {
      carrierTrackingCode: null,
      carrierStatus: { startsWith: "SPX_CREATE_" },
      status: { in: [...ORDER_PUSHABLE_STATUSES] as any },
    },
    select: {
      id: true,
      code: true,
      status: true,
      carrierStatus: true,
      carrierNote: true,
      customerPhone: true,
      receiverPhone: true,
      codAmount: true,
    },
    take: 20,
  });
  const now = Date.now();
  const due = pending.filter((o: any) => {
    const claim = parseSpxCreateClaim(o.carrierStatus);
    if (!claim) return false;
    return claim.state === "uncertain" || now - claim.at >= SPX_CREATE_CLAIM_STALE_MS;
  });
  if (due.length === 0) return 0;

  const list: unknown[] = [];
  for (let page = 0; page < 5; page++) {
    const rows = await spxCookieListRecentOrders(100, page * 100);
    list.push(...rows);
    if (rows.length < 100) break;
  }

  let adopted = 0;
  for (const o of due) {
    const claim = parseSpxCreateClaim(o.carrierStatus);
    if (!claim) continue;
    const result = findSpxListMatchResult(list, {
      orderCode: o.code,
      phone: o.receiverPhone || o.customerPhone || "",
      codAmount: Number(o.codAmount || 0),
      claimAt: claim.at,
    });
    if (result.status !== "match") continue;
    const attached = await prisma.order.findFirst({
      where: { carrierTrackingCode: result.trackingNo, id: { not: o.id } },
      select: { id: true },
    });
    if (attached) continue;
    const row: any = (list as any[]).find(
      (it) => String(it?.order_info?.spx_tn || it?.spx_tn || "") === result.trackingNo
    );
    const fee = Number(row?.order_info?.estimated_shipping_fee || 0);
    const mutual = row?.fulfillment_info?.allow_mutual_check;
    const updated = await prisma.order.updateMany({
      where: {
        id: o.id,
        carrierTrackingCode: null,
        carrierStatus: o.carrierStatus,
      },
      data: {
        status: "WAITING_SHIPPER" as any,
        carrierProvider: "SPX" as any,
        carrierTrackingCode: result.trackingNo,
        carrierStatus: null,
        ...(fee > 0 ? { carrierFee: fee } : {}),
        ...(mutual === 0 || mutual === 1
          ? { carrierNote: mergeSpxMutualCheckMarker(o.carrierNote, mutual === 1) }
          : {}),
        spxStatus: 3,
        spxStatusText: "Đang chờ lấy hàng",
        syncedToCarrierAt: new Date(),
      },
    });
    if (updated.count === 1) adopted += 1;
  }
  return adopted;
}

export async function refreshSpxTracking(options?: {
  statuses?: string[];
  includeLegacy?: boolean;
  maxOrders?: number;
}): Promise<SpxTrackingRefreshResult> {
  const now = Date.now();
  const prisma = getPrisma();
  const statuses = options?.statuses?.filter(Boolean);
  // Gan van don cho don day chua ro ket qua truoc khi lam moi hanh
  // trinh, de don vua nhan van don duoc quet luon trong cung lan nay.
  let adoptedUncertainCount = 0;
  try {
    adoptedUncertainCount = await reconcileUncertainSpxCreates(prisma);
  } catch (e: any) {
    if (
      e instanceof SpxCookieSessionExpiredError ||
      e instanceof SpxCookieNotConfiguredError
    ) {
      throw e;
    }
    console.error("[spx-tracking-refresh] doi chieu don chua ro loi:", e);
  }
  const withTracking = await prisma.order.findMany({
    where: {
      carrierTrackingCode: { not: null },
      ...(statuses?.length
        ? { status: { in: statuses as any } }
        : { status: { not: "CANCELLED" as any } }),
    },
    // Don chua duoc lam moi lau nhat truoc; neu vuot gioi han thi cac
    // lan sau tu xoay sang don con lai thay vi mai chi quet don cu.
    orderBy: [{ updatedAt: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      code: true,
      status: true,
      carrierProvider: true,
      carrierTrackingCode: true,
      carrierNote: true,
      codAmount: true,
      spxStatusText: true,
      customerId: true,
      channelId: true,
      pageId: true,
      customerName: true,
      customerPhone: true,
      receiverPhone: true,
      updatedAt: true,
    },
  });

  const priority: Record<string, number> = {
    RETURNING: 0,
    PARTIAL_RETURN: 1,
    WAITING_SHIPPER: 2,
    SHIPPED: 3,
    EXCHANGING: 4,
    DELIVERED: 5,
    PAID: 6,
  };
  const targets = withTracking
    .filter(
      (o: any) =>
        String(o.carrierProvider || "") === "SPX" ||
        String(o.carrierTrackingCode || "")
          .trim()
          .toUpperCase()
          .startsWith("SPX")
    )
    .sort(
      (a: any, b: any) =>
        (priority[String(a.status)] ?? 99) - (priority[String(b.status)] ?? 99) ||
        new Date(a.updatedAt || 0).getTime() - new Date(b.updatedAt || 0).getTime()
    )
    .slice(0, options?.maxOrders || MAX_ORDERS);

  const fetchedResults: Array<any | undefined> = new Array(targets.length);
  const pendingUpdates: Array<{ id: string; data: Record<string, unknown> }> = [];
  const pendingReturnHistory: Array<{ order: any; status: string; returnedAt?: number; reason?: string }> = [];
  const pendingFalsePartialRemovals: any[] = [];
  let refreshed = 0;
  let failed = 0;
  let deliveredCount = 0;
  let returnedCount = 0;
  let shippedCount = 0;
  let conversationEventsCreated = 0;
  let conversationEventsUpdated = 0;
  let conversationEventsUnchanged = 0;
  let conversationEventsUnlinked = 0;
  let cookieExpired = false;
  let lastError = "";

  let lastCallStartedAt = 0;
  let throttleChain: Promise<void> = Promise.resolve();
  const throttleStart = (): Promise<void> => {
    const run = throttleChain.then(async () => {
      const waitMs = lastCallStartedAt + MIN_START_GAP_MS - Date.now();
      if (waitMs > 0) await sleep(waitMs);
      lastCallStartedAt = Date.now();
    });
    throttleChain = run.catch(() => {});
    return run;
  };

  let nextIndex = 0;
  let stopped = false;
  const worker = async (): Promise<void> => {
    for (;;) {
      if (stopped) return;
      const idx = nextIndex++;
      if (idx >= targets.length) return;
      const o = targets[idx];
      await throttleStart();
      if (stopped) return;
      const trackingNo = String(o.carrierTrackingCode || "").trim();
      try {
        const info = await spxCookieTrackOrder(trackingNo);
        const eventCount = Array.isArray(info.events) ? info.events.length : 0;
        const newStatus = resolveSpxOrderStatus(info, String(o.status));
        const statusChanged =
          newStatus && newStatus !== String(o.status) ? newStatus : null;
        if (statusChanged === "DELIVERED") deliveredCount += 1;
        if (statusChanged === "RETURNED") returnedCount += 1;
        if (statusChanged === "SHIPPED") shippedCount += 1;
        const updateData: Record<string, unknown> = {};
        if (info.statusText) updateData.spxStatusText = info.statusText;
        if (statusChanged) updateData.status = statusChanged;
        // Van don huy tren SPX: ma 8 + go cho huy, don huy/xoa local
        // duoc; trang thai don giu nguyen de hoan kho dung mot lan
        // khi anh huy/xoa.
        if (spxIndicatesCancelled(info)) {
          updateData.spxStatus = 8;
          updateData.carrierStatus = null;
        }
        // Giao mot phan: COD SPX da dieu chinh khac COD goc -> ghi COD
        // thuc thu + marker phi giao mot phan SPX tra ve.
        if (spxIndicatesPartialReturn(info) && typeof info.codAmount === "number") {
          updateData.codAmount = info.codAmount;
          updateData.carrierNote = mergeSpxPartialDeliveryMarker(
            (o as any).carrierNote,
            true,
            info.partialDeliveryFee
          );
        }
        if (Object.keys(updateData).length > 0) {
          pendingUpdates.push({ id: o.id, data: updateData });
        }
        const effectiveStatus = statusChanged || String(o.status);
        if (String(o.status) === "PARTIAL_RETURN" && !isReturnStatus(effectiveStatus)) {
          pendingFalsePartialRemovals.push(o);
        }
        if (isReturnStatus(effectiveStatus)) {
          pendingReturnHistory.push({
            order: o,
            status: effectiveStatus,
            returnedAt: info.returnedTime,
            reason:
              info.statusText ||
              (info.reasonCode != null ? `SPX reason_code ${info.reasonCode}` : undefined),
          });
        }

        let conversationEvents;
        try {
          conversationEvents = await syncSpxConversationEvents(prisma, {
            trackingCode: trackingNo,
            info,
            order: o,
          });
        } catch (eventErr: any) {
          console.error(
            "[spx-tracking-refresh] ghi su kien hoi thoai loi:",
            o.code,
            eventErr
          );
          conversationEvents = {
            linked: false,
            created: 0,
            updated: 0,
            unchanged: 0,
            kinds: [],
            reason: "event_sync_error",
          };
        }
        conversationEventsCreated += conversationEvents.created;
        conversationEventsUpdated += conversationEvents.updated;
        conversationEventsUnchanged += conversationEvents.unchanged;
        if (
          !conversationEvents.linked &&
          conversationEvents.kinds.length === 0 &&
          (conversationEvents.reason === "unlinked_or_ambiguous" ||
            conversationEvents.reason === "event_sync_error")
        ) {
          conversationEventsUnlinked += 1;
        }
        refreshed += 1;
        fetchedResults[idx] = {
          code: o.code,
          ok: true,
          statusText: info.statusText || null,
          eventCount,
          statusChangedTo: statusChanged,
          conversationEvents: {
            linked: conversationEvents.linked,
            created: conversationEvents.created,
            updated: conversationEvents.updated,
            unchanged: conversationEvents.unchanged,
            kinds: conversationEvents.kinds,
            reason: conversationEvents.reason,
          },
        };
      } catch (err: any) {
        failed += 1;
        const msg = String(err?.message || err);
        lastError = msg;
        fetchedResults[idx] = { code: o.code, ok: false, error: msg };
        if (
          err instanceof SpxCookieSessionExpiredError ||
          err instanceof SpxCookieNotConfiguredError
        ) {
          cookieExpired = err instanceof SpxCookieSessionExpiredError;
          stopped = true;
          return;
        }
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker())
  );

  let legacyConversationEvents: any = null;
  if (options?.includeLegacy && !stopped) {
    try {
      const legacyInfo = await spxCookieTrackOrder("SPXVN06085331831C");
      legacyConversationEvents = await syncSpxConversationEvents(prisma, {
        trackingCode: "SPXVN06085331831C",
        info: legacyInfo,
        conversationId: "fb_conv_1268198526371807_41484171591169776",
        requireGenericNearDelivered: true,
      });
      conversationEventsCreated += legacyConversationEvents.created;
      conversationEventsUpdated += legacyConversationEvents.updated;
      conversationEventsUnchanged += legacyConversationEvents.unchanged;
    } catch (legacyErr: any) {
      console.error(
        "[spx-tracking-refresh] backfill su kien legacy loi:",
        legacyErr
      );
      legacyConversationEvents = {
        linked: false,
        created: 0,
        updated: 0,
        unchanged: 0,
        kinds: [],
        reason: "legacy_event_sync_error",
      };
      if (legacyErr instanceof SpxCookieSessionExpiredError) {
        cookieExpired = true;
        lastError = String(legacyErr?.message || legacyErr);
      }
    }
  }

  const results = fetchedResults.filter(Boolean);
  if (pendingUpdates.length > 0) {
    try {
      await (prisma as any).$transaction(
        pendingUpdates.map((u) =>
          prisma.order.update({ where: { id: u.id }, data: u.data as any })
        ),
        { maxWait: 15000, timeout: 60000 }
      );
    } catch (e: any) {
      console.error("[spx-tracking-refresh] ghi batch loi:", e);
      if (!lastError) lastError = String(e?.message || e);
    }
  }
  // Lịch sử hoàn ghi sau khi trạng thái đơn đã lưu; upsert theo orderId
  // nên đồng bộ lặp không tạo trùng và không xóa lịch sử cũ.
  for (const order of pendingFalsePartialRemovals) {
    try {
      await removeFalsePartialReturnHistory(prisma, order);
    } catch (e: any) {
      console.error("[spx-tracking-refresh] xoa lich su hoan gia loi:", order?.code, e);
      if (!lastError) lastError = String(e?.message || e);
    }
  }
  for (const item of pendingReturnHistory) {
    try {
      await recordCustomerReturnHistory(prisma, item.order, {
        status: item.status as any,
        returnedAt: item.returnedAt,
        reason: item.reason,
        source: "SPX_SYNC",
      });
    } catch (e: any) {
      console.error("[spx-tracking-refresh] ghi lich su hoan loi:", item.order?.code, e);
      if (!lastError) lastError = String(e?.message || e);
    }
  }

  const summary = {
    total: targets.length,
    refreshed,
    failed,
    deliveredCount,
    returnedCount,
    shippedCount,
    conversationEventsCreated,
    conversationEventsUpdated,
    conversationEventsUnchanged,
    conversationEventsUnlinked,
    cookieExpired,
    adoptedUncertainCount,
  };
  try {
    await setCfg(prisma, "spx_tracking_last_refresh_at", new Date(now).toISOString());
    await setCfg(prisma, "spx_tracking_last_refresh_result", JSON.stringify(summary));
    await setCfg(
      prisma,
      "spx_tracking_last_error",
      cookieExpired || failed > 0 ? lastError : ""
    );
  } catch (e) {
    console.warn("[spx-tracking-refresh] khong ghi duoc AppConfig:", e);
  }

  return {
    checkedAt: new Date(now).toISOString(),
    ...summary,
    legacyConversationEvents,
    error: lastError || null,
    results,
  };
}

async function acquireLease(prisma: any, token: string): Promise<boolean> {
  const key = "spx_tracking_auto_lease";
  const value = `${new Date(Date.now() + LEASE_MS).toISOString()}|${token}`;
  const existing = await prisma.appConfig.findUnique({ where: { key } });
  if (!existing) {
    try {
      await prisma.appConfig.create({ data: { key, value } });
      return true;
    } catch (e: any) {
      if (e?.code !== "P2002") throw e;
      return false;
    }
  }
  const until = Date.parse(String(existing.value || "").split("|")[0]);
  if (Number.isFinite(until) && until > Date.now()) return false;
  const updated = await prisma.appConfig.updateMany({
    where: { key, value: existing.value },
    data: { value },
  });
  return updated.count === 1;
}

export async function refreshSpxTrackingIfDue(): Promise<SpxTrackingAutoRefreshResult> {
  const prisma = getPrisma();
  const keys = [
    "spx_tracking_last_refresh_at",
    "spx_tracking_auto_last_attempt_at",
    "spx_tracking_auto_last_success_at",
    "spx_tracking_auto_last_error",
  ];
  const rows = await prisma.appConfig.findMany({ where: { key: { in: keys } } });
  const cfg = new Map(rows.map((r: any) => [r.key, r.value]));
  const lastRefreshAt = cfg.get("spx_tracking_last_refresh_at") || null;
  const lastAttemptAt = cfg.get("spx_tracking_auto_last_attempt_at") || null;
  const lastSuccessAt = cfg.get("spx_tracking_auto_last_success_at") || null;
  const lastError = cfg.get("spx_tracking_auto_last_error") || "";
  const stale =
    !lastSuccessAt || Date.now() - Date.parse(lastSuccessAt) > AUTO_STALE_MS;

  if (
    lastRefreshAt &&
    Date.now() - Date.parse(lastRefreshAt) < AUTO_MIN_INTERVAL_MS
  ) {
    return {
      ok: true,
      skipped: true,
      reason: "throttled",
      stale,
      lastAttemptAt,
      lastSuccessAt,
      lastError,
    };
  }

  const token = randomUUID();
  if (!(await acquireLease(prisma, token))) {
    return {
      ok: true,
      skipped: true,
      reason: "lease_held",
      stale,
      lastAttemptAt,
      lastSuccessAt,
      lastError,
    };
  }

  const attemptAt = new Date().toISOString();
  try {
    await setCfg(prisma, "spx_tracking_auto_last_attempt_at", attemptAt);
    const refresh = await refreshSpxTracking({
      statuses: ["WAITING_SHIPPER", "SHIPPED", "RETURNING", "PARTIAL_RETURN", "EXCHANGING", "DELIVERED", "PAID"],
      includeLegacy: false,
    });
    const { results: _results, ...summary } = refresh;
    const failedHard = refresh.cookieExpired || refresh.failed > 0;
    const successAt = failedHard ? lastSuccessAt : new Date().toISOString();
    await setCfg(
      prisma,
      "spx_tracking_auto_last_result",
      JSON.stringify(summary)
    );
    await setCfg(
      prisma,
      "spx_tracking_auto_last_error",
      failedHard ? refresh.error || "spx_refresh_failed" : ""
    );
    if (!failedHard && successAt) {
      await setCfg(prisma, "spx_tracking_auto_last_success_at", successAt);
    }
    return {
      ok: !failedHard,
      skipped: false,
      stale: failedHard ? stale : false,
      lastAttemptAt: attemptAt,
      lastSuccessAt: successAt,
      lastError: failedHard ? refresh.error || "spx_refresh_failed" : "",
      refresh: summary,
    };
  } catch (err: any) {
    const msg = String(err?.message || err);
    await setCfg(prisma, "spx_tracking_auto_last_error", msg).catch(() => {});
    return {
      ok: false,
      skipped: false,
      reason: "error",
      stale: true,
      lastAttemptAt: attemptAt,
      lastSuccessAt,
      lastError: msg,
    };
  } finally {
    await prisma.appConfig
      .updateMany({
        where: {
          key: "spx_tracking_auto_lease",
          value: { endsWith: `|${token}` },
        },
        data: { value: `${new Date(0).toISOString()}|released` },
      })
      .catch(() => {});
  }
}

/**
 * Manual SPX refresh for the explicit "Đồng bộ" button.
 *
 * Unlike refreshSpxTrackingIfDue(), this is not throttled: pressing the
 * button always checks active SPX orders. It shares the same DB lease as
 * automatic refresh, so manual/auto/cron runs cannot overlap. Errors are
 * returned as a summary instead of thrown, allowing message sync to
 * succeed even when SPX is unavailable or its cookie has expired.
 */
export async function refreshSpxTrackingManual(): Promise<SpxTrackingAutoRefreshResult> {
  const prisma = getPrisma();
  const token = randomUUID();
  let leaseAcquired = false;
  try {
    leaseAcquired = await acquireLease(prisma, token);
    if (!leaseAcquired) {
      return {
        ok: true,
        skipped: true,
        reason: "lease_held",
        stale: false,
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastError: "",
      };
    }

    const attemptAt = new Date().toISOString();
    await setCfg(prisma, "spx_tracking_manual_last_attempt_at", attemptAt);
    const refresh = await refreshSpxTracking({
      statuses: ["WAITING_SHIPPER", "SHIPPED", "RETURNING", "PARTIAL_RETURN", "EXCHANGING", "DELIVERED", "PAID"],
      includeLegacy: false,
    });
    const { results: _results, ...summary } = refresh;
    const failedHard = refresh.cookieExpired || refresh.failed > 0;
    const successAt = failedHard ? null : new Date().toISOString();
    await setCfg(
      prisma,
      "spx_tracking_manual_last_result",
      JSON.stringify(summary)
    );
    await setCfg(
      prisma,
      "spx_tracking_manual_last_error",
      failedHard ? refresh.error || "spx_refresh_failed" : ""
    );
    if (successAt) {
      await setCfg(prisma, "spx_tracking_manual_last_success_at", successAt);
    }
    return {
      ok: !failedHard,
      skipped: false,
      stale: failedHard,
      lastAttemptAt: attemptAt,
      lastSuccessAt: successAt,
      lastError: failedHard ? refresh.error || "spx_refresh_failed" : "",
      refresh: summary,
    };
  } catch (err: any) {
    const msg = String(err?.message || err);
    await setCfg(prisma, "spx_tracking_manual_last_error", msg).catch(() => {});
    return {
      ok: false,
      skipped: false,
      reason: "error",
      stale: true,
      lastAttemptAt: new Date().toISOString(),
      lastSuccessAt: null,
      lastError: msg,
    };
  } finally {
    if (leaseAcquired) {
      await prisma.appConfig
        .updateMany({
          where: {
            key: "spx_tracking_auto_lease",
            value: { endsWith: `|${token}` },
          },
          data: { value: `${new Date(0).toISOString()}|released` },
        })
        .catch(() => {});
    }
  }
}
