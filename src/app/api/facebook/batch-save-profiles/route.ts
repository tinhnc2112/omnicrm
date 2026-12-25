import { NextResponse } from "next/server";
import fs from "fs";
import os from "os";
import path from "path";
import { getPrisma } from "@/lib/prisma";
import { metaClient } from "@/lib/metaFacebookClient";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import {
  exactThreadIdFromUrl,
  filterConflictingAssignments,
  isRealFbcdnAvatar,
  resolveBatchProfileTarget,
} from "@/lib/facebookProfileMatch";

// Batch-save avatar/profile resolutions from the Extension.
// Progress is durable in AppConfig (avatar_backfill_progress); the old
// %TEMP%/avatar_backfill.json is read once as fallback/migration only.
// Customer lookups are batched (no N+1): one conversation query, one
// customer query, one transaction of updates per batch.
const PROGRESS_KEY = "avatar_backfill_progress";
const MAX_UPDATES = 500;

interface BackfillProgress {
  startedAt?: string;
  lastAt?: string;
  scannedTotal?: number;
  withAvatarTotal?: number;
  savedTotal?: number;
  skippedTotal?: number;
  batches?: number;
  nextBefore?: unknown;
  total?: number;
  done?: boolean;
  error?: string | null;
}

const isRealAvatar = isRealFbcdnAvatar;

function unboxAvatarUrl(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v && typeof (v as { uri?: unknown }).uri === "string") {
    return (v as { uri: string }).uri;
  }
  return null;
}

async function loadProgress(): Promise<BackfillProgress> {
  const prisma = getPrisma();
  const row = await prisma.appConfig.findUnique({ where: { key: PROGRESS_KEY } });
  if (row?.value) {
    try {
      return JSON.parse(row.value) as BackfillProgress;
    } catch {
      return {};
    }
  }
  // Legacy fallback: migrate the tmp file into AppConfig once.
  try {
    const legacy = JSON.parse(
      fs.readFileSync(path.join(os.tmpdir(), "avatar_backfill.json"), "utf8")
    ) as BackfillProgress;
    await saveProgress(legacy).catch(() => {});
    return legacy;
  } catch {
    return {};
  }
}

async function saveProgress(state: BackfillProgress): Promise<void> {
  const value = JSON.stringify(state);
  await getPrisma().appConfig.upsert({
    where: { key: PROGRESS_KEY },
    create: { key: PROGRESS_KEY, value },
    update: { value },
  });
}

interface UpdateItem {
  threadId?: string;
  globalId: string;
  customerId?: string;
  avatarUrl?: unknown;
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const { updates, backfill, scanned, nextBefore, done, total, pageId } = body ?? {};

    if (done === true && backfill === true) {
      const prev = await loadProgress();
      await saveProgress({
        ...prev,
        lastAt: new Date().toISOString(),
        done: true,
        nextBefore: null,
      });
      return NextResponse.json({ ok: true, done: true });
    }

    if (!Array.isArray(updates) || updates.length === 0) {
      return NextResponse.json({ ok: false, error: "Empty updates" }, { status: 400 });
    }
    if (updates.length > MAX_UPDATES) {
      return NextResponse.json({ ok: false, error: "Too many updates" }, { status: 413 });
    }

    const items: UpdateItem[] = [];
    for (const raw of updates) {
      const globalId = typeof raw?.globalId === "string" ? raw.globalId : String(raw?.globalId ?? "");
      if (!/^\d{5,30}$/.test(globalId)) continue;
      items.push({
        globalId,
        threadId:
          typeof raw?.threadId === "string" && /^\d{5,30}$/.test(raw.threadId)
            ? raw.threadId
            : undefined,
        customerId: typeof raw?.customerId === "string" ? raw.customerId.slice(0, 200) : undefined,
        avatarUrl: raw?.avatarUrl,
      });
    }
    if (items.length === 0) {
      return NextResponse.json({ ok: false, error: "No valid updates" }, { status: 400 });
    }

    const prisma = getPrisma();
    const customerIds = [...new Set(items.map((i) => i.customerId).filter(Boolean))] as string[];
    const threadIds = [...new Set(items.map((i) => i.threadId).filter(Boolean))] as string[];

    // One query for every conversation that could match, one for the
    // customers named directly. No per-item queries.
    const [convs, directCustomers] = await Promise.all([
      customerIds.length || threadIds.length
        ? prisma.conversation.findMany({
            where: {
              OR: [
                ...(customerIds.length ? [{ customerId: { in: customerIds } }] : []),
                ...threadIds.map((t) => ({
                  customer: { fbThreadUrl: { contains: `/inbox/${t}` } },
                })),
              ],
            },
            select: { id: true, customerId: true, customer: { select: { fbThreadUrl: true } } },
          })
        : Promise.resolve([]),
      customerIds.length
        ? prisma.customer.findMany({
            where: { id: { in: customerIds } },
            select: { id: true, avatar: true, fbProfileUrl: true, fbGlobalUid: true, fbThreadUrl: true },
          })
        : Promise.resolve([]),
    ]);

    // Khop thread CHINH XAC: /inbox/123 khong duoc khop thread 1234.
    // Mot thread chi toi nhieu khach thi de nguyen tap hop de buoc chon
    // dich coi la mo ho va bo qua, khong lay nguoi cuoi cung.
    const customerIdsByThread = new Map<string, Set<string>>();
    const convCountByCustomer = new Map<string, number>();
    for (const conv of convs) {
      convCountByCustomer.set(conv.customerId, (convCountByCustomer.get(conv.customerId) || 0) + 1);
      const exact = exactThreadIdFromUrl(conv.customer?.fbThreadUrl);
      if (exact && threadIds.includes(exact)) {
        if (!customerIdsByThread.has(exact)) customerIdsByThread.set(exact, new Set());
        customerIdsByThread.get(exact)!.add(conv.customerId);
      }
    }
type KnownCustomer = {
      id: string;
      avatar: string | null;
      fbProfileUrl: string | null;
      fbGlobalUid: string | null;
      fbThreadUrl?: string | null;
    };
    const knownCustomers = new Map<string, KnownCustomer>(
      (directCustomers as KnownCustomer[]).map((c): [string, KnownCustomer] => [c.id, c])
    );
    const missingIds = [
      ...new Set(
        [...customerIdsByThread.values()].flatMap((ids) => [...ids]).filter((id) => !knownCustomers.has(id))
      ),
    ];
    if (missingIds.length) {
      const extra = await prisma.customer.findMany({
        where: { id: { in: missingIds } },
        select: { id: true, avatar: true, fbProfileUrl: true, fbGlobalUid: true, fbThreadUrl: true },
      });
      for (const c of extra) knownCustomers.set(c.id, c);
    }

    // UID da thuoc ve khach khac trong DB thi khong gan trung cho khach nay.
    const uidOwners = await prisma.customer.findMany({
      where: { fbGlobalUid: { in: [...new Set(items.map((i) => i.globalId))] } },
      select: { id: true, fbGlobalUid: true },
    });
    const ownerByGlobalUid = new Map(
      uidOwners.map((c: any) => [c.fbGlobalUid as string, c.id as string])
    );

    // Khach moi qua webhook chua co fbThreadUrl/fbGlobalUid trong DB nen
    // Extension quet duoc anh van khong khop duoc vao ho so. Doi chieu
    // thread -> PSID bang Graph (doc nhe, khong keo tin) roi khop dung
    // customerId fb_cust_<psid>; chi lam khi con item chua khop duoc.
    const threadUrlByCustomer = new Map<string, string>();
    const hasUnmatched = items.some((item) => {
      if (ownerByGlobalUid.has(item.globalId)) return false;
      return !resolveBatchProfileTarget(
        item,
        new Set(knownCustomers.keys()),
        customerIdsByThread
      );
    });
    if (hasUnmatched && typeof pageId === "string" && /^\d{5,30}$/.test(pageId)) {
      try {
        const cfg = await getFbWebhookConfig();
        const page = (cfg.connectedPages || []).find(
          (p) => p.pageId === pageId && p.isActive && p.pageAccessToken
        );
        if (page) {
          const threadMap = await metaClient.getConversationThreadMap(
            page.pageId,
            page.pageAccessToken,
            100
          );
          const wantedThreads = new Set(threadIds);
          const mapped = threadMap.filter((row) => wantedThreads.has(row.threadId));
          const mappedCustomerIds = [...new Set(mapped.map((row) => `fb_cust_${row.psid}`))];
          const missingMappedIds = mappedCustomerIds.filter((id) => !knownCustomers.has(id));
          if (missingMappedIds.length) {
            const extra = await prisma.customer.findMany({
              where: { id: { in: missingMappedIds } },
              select: { id: true, avatar: true, fbProfileUrl: true, fbGlobalUid: true, fbThreadUrl: true },
            });
            for (const c of extra) knownCustomers.set(c.id, c);
          }
          for (const row of mapped) {
            const customerId = `fb_cust_${row.psid}`;
            if (!knownCustomers.has(customerId)) continue;
            if (!customerIdsByThread.has(row.threadId)) {
              customerIdsByThread.set(row.threadId, new Set());
            }
            customerIdsByThread.get(row.threadId)!.add(customerId);
            threadUrlByCustomer.set(
              customerId,
              row.link.startsWith("http") ? row.link : `https://www.facebook.com${row.link}`
            );
          }
        }
      } catch {
        // Graph loi thi giu khop cu (thread/UID da luu), khong chan luu avatar.
      }
    }

    let updatedCount = 0;
    let probeWithAvatar = 0;
    const savedCustomers = new Set<string>();
    const skippedCustomers = new Set<string>();
    const patches = new Map<
      string,
      { fbProfileUrl?: string; fbGlobalUid?: string; avatar?: string; fbThreadUrl?: string }
    >();

    const assignments: Array<{
      customerId: string;
      globalId: string;
      realAvatar: string | null;
    }> = [];
    for (const item of items) {
      const avatarStr = unboxAvatarUrl(item.avatarUrl);
      const realAvatar = isRealAvatar(avatarStr) ? avatarStr : null;
      if (realAvatar) probeWithAvatar++;
      const target =
        resolveBatchProfileTarget(
          item,
          new Set(knownCustomers.keys()),
          customerIdsByThread
        ) || ownerByGlobalUid.get(item.globalId) || null;
      if (!target) continue;
      if (!knownCustomers.has(target)) {
        const owner = await prisma.customer.findUnique({
          where: { id: target },
          select: { id: true, avatar: true, fbProfileUrl: true, fbGlobalUid: true, fbThreadUrl: true },
        });
        if (owner) knownCustomers.set(owner.id, owner);
      }
      assignments.push({ customerId: target, globalId: item.globalId, realAvatar });
    }
    for (const assignment of filterConflictingAssignments(assignments)) {
      const cid = assignment.customerId;
      const cust = knownCustomers.get(cid);
      if (!cust) continue;
      // Khach da co UID khac: khong ghi de UID/profile/avatar bang UID
      // moi (co the la gan nham nguoi).
      if (cust.fbGlobalUid && cust.fbGlobalUid !== assignment.globalId) continue;
      const uidOwner = ownerByGlobalUid.get(assignment.globalId);
      if (uidOwner && uidOwner !== cid) continue;
      updatedCount += convCountByCustomer.get(cid) || 1;
      const profileUrl = `https://facebook.com/${assignment.globalId}`;
      const patch = patches.get(cid) || {};
      if (cust.fbProfileUrl !== profileUrl) patch.fbProfileUrl = profileUrl;
      if (cust.fbGlobalUid !== assignment.globalId) patch.fbGlobalUid = assignment.globalId;
      const mappedThreadUrl = threadUrlByCustomer.get(cid);
      if (mappedThreadUrl && cust.fbThreadUrl !== mappedThreadUrl) {
        patch.fbThreadUrl = mappedThreadUrl;
      }
      if (assignment.realAvatar && !isRealAvatar(cust.avatar)) {
        patch.avatar = assignment.realAvatar;
        savedCustomers.add(cid);
      } else if (assignment.realAvatar) {
        skippedCustomers.add(cid);
      }
      if (Object.keys(patch).length) patches.set(cid, patch);
    }

    if (patches.size) {
      await prisma.$transaction(
        [...patches.entries()].map(([id, data]) =>
          prisma.customer.update({ where: { id }, data })
        )
      );
    }
    const skipped = [...skippedCustomers].filter((cid) => !savedCustomers.has(cid)).length;

    if (backfill === true) {
      const prev = await loadProgress();
      await saveProgress({
        startedAt: prev.startedAt || new Date().toISOString(),
        lastAt: new Date().toISOString(),
        scannedTotal: Math.max(prev.scannedTotal || 0, typeof scanned === "number" ? scanned : 0),
        withAvatarTotal: (prev.withAvatarTotal || 0) + probeWithAvatar,
        savedTotal: (prev.savedTotal || 0) + savedCustomers.size,
        skippedTotal: (prev.skippedTotal || 0) + skipped,
        batches: (prev.batches || 0) + 1,
        nextBefore: nextBefore ?? prev.nextBefore ?? null,
        total: typeof total === "number" && total > 0 ? total : prev.total || 0,
        done: false,
        error: null,
      });
    }

    // Tra avatar theo dung customerId da khop de client cap nhat danh
    // sach Hop thu ngay, khong phai khop lai theo link thread tren
    // client (diem khien avatar truoc day chi hien sau khi click).
    const resolvedAvatars = filterConflictingAssignments(assignments)
      .filter((a) => {
        if (!a.realAvatar) return false;
        const cust = knownCustomers.get(a.customerId);
        if (cust?.fbGlobalUid && cust.fbGlobalUid !== a.globalId) return false;
        const uidOwner = ownerByGlobalUid.get(a.globalId);
        return !uidOwner || uidOwner === a.customerId;
      })
      .map((a) => ({
        customerId: a.customerId,
        globalId: a.globalId,
        avatarUrl: a.realAvatar,
      }));
    return NextResponse.json({
      ok: true,
      updatedCount,
      withAvatar: probeWithAvatar,
      savedAvatarCount: savedCustomers.size,
      skippedRealAvatar: skipped,
      resolvedAvatars,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Lỗi lưu batch profiles" },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const prisma = getPrisma();
    const [backfill, totalConversations, totalCustomers, customerAvatars, conversationAvatars] =
      await Promise.all([
        loadProgress(),
        prisma.conversation.count(),
        prisma.customer.count(),
        prisma.customer.findMany({ select: { avatar: true } }),
        prisma.conversation.findMany({
          select: { customer: { select: { avatar: true } } },
        }),
      ]);
    const customersWithAvatar = customerAvatars.filter((c: any) =>
      isRealFbcdnAvatar(c.avatar)
    ).length;
    const conversationsWithAvatar = conversationAvatars.filter((c: any) =>
      isRealFbcdnAvatar(c.customer?.avatar)
    ).length;
    return NextResponse.json({
      ok: true,
      backfill: Object.keys(backfill).length ? backfill : null,
      totals: {
        totalConversations,
        conversationsWithAvatar,
        totalCustomers,
        customersWithAvatar,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Lỗi đọc trạng thái backfill" },
      { status: 500 }
    );
  }
}
