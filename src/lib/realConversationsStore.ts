// Kho hoi thoai/tin nhan — GĐ2 Neon (Prisma).
// Giu nguyen ten ham + shape tra ve (kieu JSON cu) de route/component khoi
// sua, chi doi ruot tu doc/ghi file real_messages_store.json sang Prisma.
// Luu y: tin moi co createdAt THAT (tu Worker/Graph/Zalo); tin cu giu
// createdAt tong hop tu luc import (thu tu dung nho seq).
import { Conversation, Customer, Message, MessageAttachment, TelecomCarrier } from "@/types";
import { detectCarrier, extractPhonesFromText, parseVietnameseAddress } from "./vietnameseAddressParser";
import { maybeCreateOrderFromPhone, maybeCreateRepeatOrderForConversation, resolvePhoneCustomer } from "./autoOrderFromPhone";
import { metaClient } from "./metaFacebookClient";
import { getFbWebhookConfig } from "./webhookConfig";
import { getPrisma } from "./prisma";
import { Prisma } from "@prisma/client";
import { formatHHMM, formatLastMessageTime, toConversation, toCustomer, toMessage } from "./mappers";
import {
  assignCommentThreads,
  classifyPagePostSource,
  commentConversationId,
  commentCustomerId,
  commentSourceRank,
  dedupeAdStories,
  dedupeComments,
  extractFeedCommentEvents,
  groupFeedCommentEvents,
  pagePostBelongsToPage,
  resolveStoryPageId,
  sanitizeMetaError,
  shouldSealCommentCount,
} from "./facebookAdsLogic.js";
import {
  getAdsConfig,
  saveAdsLastSyncStatus,
} from "./facebookAdsConfig";
import { publicAdsStatus } from "./facebookAdsLogic.js";
import { nextUnreadCount } from "./conversationUnreadLogic.js";
import {
  clampLimit,
  deltaCursorDecision,
  encodeLeaseValue,
  isRawConversationMerged,
  leaseIsHeld,
  pageConversationIdentity,
  parseLeaseValue,
  pickPageConversation,
  resolveProgressPage,
} from "./syncReliabilityLogic.js";
import {
  extractReplyToMid,
  extractReplyToText,
  type MessageReplySnapshot,
} from "./messageReplyLogic";
import {
  customerNameFromRawConversation,
  isPlaceholderCustomerName,
  profileDisplayName,
  realCustomerName,
} from "./customerNameLogic.js";
import {
  attachmentPlaceholder,
  graphAttachmentToMessageAttachment,
  normalizeMessageAttachments,
} from "./messageAttachments";

const CONV_INCLUDE = {
  customer: {
    include: {
      returnHistory: {
        orderBy: { returnedAt: "desc" },
        take: 20,
      },
    },
  },
  channel: true,
  tags: true,
} as const;

const MSG_ORDER: Prisma.MessageOrderByWithRelationInput[] = [{ createdAt: "asc" }, { seq: "asc" }];
const toJsonValue = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

async function replyFieldsFor(
  prisma: any,
  conversationId: string,
  replyTo?: MessageReplySnapshot | { externalMsgId?: string; content?: string; senderName?: string } | null
) {
  const externalMsgId = String(replyTo?.externalMsgId || "").trim();
  if (!externalMsgId) return {};
  let content = String(replyTo?.content || "").trim();
  let senderName = String(replyTo?.senderName || "").trim();
  if (!content || !senderName) {
    const quoted = await prisma.message.findFirst({
      where: {
        conversationId,
        OR: [{ externalMsgId }, { id: externalMsgId }],
      },
      select: { content: true, senderName: true },
    }).catch(() => null);
    if (!content) content = String(quoted?.content || "").trim();
    if (!senderName) senderName = String(quoted?.senderName || "").trim();
  }
  return {
    replyToExternalMsgId: externalMsgId,
    replyToContent: content || "[Tin nhắn]",
    replyToSenderName: senderName || null,
  };
}

// ---------------------------------------------------------------------------
// Truy van moi cho poll delta + initial load (khong tra toan bo store)
// ---------------------------------------------------------------------------
export interface ConversationsDelta {
  serverTime: number;
  hasMore?: boolean;
  nextSinceId?: string;
  conversations: Conversation[];
  messages: Record<string, Message[]>;
  customers: Record<string, Customer>;
  deletedConversationIds: string[];
}

/** Initial load: 100 hoi thoai moi nhat + tin cua hoi thoai moi nhat. */
export async function getInitialConversations(limit = 100): Promise<ConversationsDelta> {
  const queryStartedAt = Date.now();
  limit = clampLimit(limit, 100, 100);
  const prisma = getPrisma();
  // Chay song song 2 truy van hoi thoai (truoc day chay noi tiep, moi truy
  // van phai doi 1 ket noi trong pool Neon chi co 5 ket noi — luc pool
  // ban thi initial load cho rat lau).
  const [convs, commentConvs] = await Promise.all([
    prisma.conversation.findMany({
      include: CONV_INCLUDE,
      // Sap phu theo id de thu tu on dinh khi nhieu hoi thoai trung
      // lastMessageAt (import Neon dat cung moc cho 631 hoi thoai).
      orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      take: limit,
    }),
    // Gom them cac hoi thoai binh luan moi nhat (toi da 100, moi khach mot hoi thoai): binh luan cuoi
    // cung tren Trang la thang 11, nam o vi tri ~924 trong danh sach nen neu
    // chi lay top 100 thi loc "Binh luan" se trong tron du binh luan da co
    // trong kho. Gop vao roi sap lai theo lastMessageAt (giu dung thu tu
    // thoi gian, chi de loc thay ngay ma khong can cuon ~10 trang).
    prisma.conversation.findMany({
      where: { id: { startsWith: "fb_comment_" } },
      include: CONV_INCLUDE,
      orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      take: 100,
    }),
  ]);
  const seenIds = new Set(convs.map((c: any) => c.id));
  for (const c of commentConvs) {
    if (!seenIds.has(c.id)) {
      convs.push(c);
      seenIds.add(c.id);
    }
  }
  convs.sort(
    (a: any, b: any) =>
      new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime() ||
      String(b.id).localeCompare(String(a.id))
  );
  const customers: Record<string, Customer> = {};
  for (const c of convs) {
    if (c.customer) customers[c.customer.id] = toCustomer(c.customer);
  }
  const messages: Record<string, Message[]> = {};
  if (convs.length > 0) {
    const topId = convs[0].id;
    // 100 tin MOI NHAT cua hoi thoai moi nhat (desc roi dao lai asc).
    // The SPX lay rieng va gop vao: moc van chuyen co the nam ngoai cua
    // so 100 tin nhung van phai thay trong timeline.
    const [rows, systemRows] = await Promise.all([
      prisma.message.findMany({
        where: { conversationId: topId },
        orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
        take: 100,
      }),
      prisma.message.findMany({
        where: {
          conversationId: topId,
          senderType: "SYSTEM",
          id: { startsWith: "spx_event_" },
        },
        orderBy: MSG_ORDER,
        take: 200,
      }),
    ]);
    const mergedRows = [...rows.reverse()];
    const seenRowIds = new Set(mergedRows.map((m: any) => m.id));
    for (const m of systemRows as any[]) {
      if (!seenRowIds.has(m.id)) mergedRows.push(m);
    }
    mergedRows.sort(
      (a: any, b: any) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
        Number(a.seq || 0) - Number(b.seq || 0)
    );
    messages[topId] = mergedRows.map((m: any) => toMessage(m));
  }
  return {
    serverTime: queryStartedAt,
    conversations: convs.map((c: any) => toConversation(c)),
    messages,
    customers,
    deletedConversationIds: [],
  };
}

/**
 * Hoi thoai cu hon moc `before` (theo lastMessageAt desc) — dung cho
 * "tai them" khi cuon xuong cuoi danh sach. Chi tra metadata + khach,
 * khong kem tin nhan (tin tai rieng khi bam mo hoi thoai).
 */
export async function getOlderConversations(
  beforeMs: number,
  limit = 60,
  beforeId = ""
): Promise<ConversationsDelta> {
  limit = clampLimit(limit, 60, 100);
  const prisma = getPrisma();
  const before = new Date(beforeMs);
  const convs = await prisma.conversation.findMany({
    // Cursor kep (lastMessageAt, id): nhieu hoi thoai trung lastMessageAt
    // (631 hoi thoai cung moc 02/12 15:04:29.676Z) nen chi dung `lt` theo
    // moc se bo sot ca nhom trung. Dung id lam khoa phu de khong sot.
    where: beforeId
      ? {
          OR: [
            { lastMessageAt: { lt: before } },
            { lastMessageAt: before, id: { lt: beforeId } },
          ],
        }
      : { lastMessageAt: { lt: before } },
    include: CONV_INCLUDE,
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  const customers: Record<string, Customer> = {};
  for (const c of convs) {
    if (c.customer) customers[c.customer.id] = toCustomer(c.customer);
  }
  return {
    serverTime: Date.now(),
    conversations: convs.map((c: any) => toConversation(c)),
    messages: {},
    customers,
    deletedConversationIds: [],
  };
}

/** Delta poll: chi hoi thoai/tin doi sau moc `since` (ms epoch).
 * Cursor kep (updatedAt, id): lo bi cat o `limit` thi serverTime dung
 * o hoi thoai cuoi da tra + nextSinceId, khong nhay qua phan chua tra
 * (ke ca nhieu hoi thoai trung updatedAt den mili-giay). */
export async function getConversationsDelta(
  sinceMs: number,
  limit = 50,
  sinceId = ""
): Promise<ConversationsDelta> {
  const queryStartedAt = Date.now();
  limit = clampLimit(limit, 50, 50);
  const prisma = getPrisma();
  const since = new Date(sinceMs);
  // Tin moi chi ve kho SAU khi poll truoc tra du lieu: createdAt cua tin
  // la GIO META GUI, moc `since` la gio server. Lay lui 15 phut de bat
  // tin gop tre; frontend dedupe theo id.
  const DELTA_MSG_LOOKBACK_MS = 15 * 60 * 1000;
  const msgSince = new Date(sinceMs - DELTA_MSG_LOOKBACK_MS);
  const rows = await prisma.conversation.findMany({
    where: sinceId
      ? {
          OR: [
            { updatedAt: { gt: since } },
            { updatedAt: since, id: { gt: sinceId } },
          ],
        }
      : { updatedAt: { gt: since } },
    include: CONV_INCLUDE,
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  const decision = deltaCursorDecision(rows, limit, queryStartedAt);
  const convs = decision.page;
  const customers: Record<string, Customer> = {};
  const messages: Record<string, Message[]> = {};
  for (const c of convs) {
    if (c.customer) customers[c.customer.id] = toCustomer(c.customer);
  }
  // Tin theo TUNG hoi thoai (100 tin moi nhat/hoi thoai): truy van
  // chung take 500 se cat mat tin cua hoi thoai o cuoi lo ma cursor
  // van tien qua. Chay theo cum 2 hoi thoai (4 truy van song song,
  // pool Neon 5 ket noi). The SPX lay rieng nhu cu.
  for (let i = 0; i < convs.length; i += 2) {
    const batch = convs.slice(i, i + 2);
    await Promise.all(
      batch.map(async (c: any) => {
        const [msgRows, systemRows] = await Promise.all([
          prisma.message.findMany({
            where: { conversationId: c.id, createdAt: { gt: msgSince } },
            orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
            take: 100,
          }),
          prisma.message.findMany({
            where: {
              conversationId: c.id,
              senderType: "SYSTEM",
              id: { startsWith: "spx_event_" },
            },
            orderBy: MSG_ORDER,
            take: 200,
          }),
        ]);
        const merged = [...msgRows.reverse()];
        const seen = new Set(merged.map((m: any) => m.id));
        for (const m of systemRows as any[]) {
          if (!seen.has(m.id)) merged.push(m);
        }
        merged.sort(
          (a: any, b: any) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
            Number(a.seq || 0) - Number(b.seq || 0)
        );
        if (merged.length) messages[c.id] = merged.map((m: any) => toMessage(m));
      })
    );
  }
  return {
    serverTime: decision.serverTime,
    hasMore: decision.hasMore,
    nextSinceId: decision.nextSinceId,
    conversations: convs.map((c: any) => toConversation(c)),
    messages,
    customers,
    deletedConversationIds: [],
  };
}

/** Tin cua 1 hoi thoai (100 tin moi nhat) — dung khi bam mo hoi thoai. */
export async function getConversationMessages(
  conversationId: string,
  limit = 100
): Promise<Message[]> {
  limit = clampLimit(limit, 100, 100);
  const prisma = getPrisma();
  // Lay 100 tin MOI NHAT (lay desc roi dao lai asc de hien thi): lay asc
  // + take se tra 100 tin CU NHAT, hoi thoai dai (>100 tin) se thieu tin
  // moi — dung nhu ten goi o route ("100 tin moi nhat").
  const [rows, systemRows] = await Promise.all([
    prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
      take: limit,
    }),
    // The thong bao SPX khong duoc bien mat chi vi hoi thoai da co hon
    // 100 tin sau moc giao hang.
    prisma.message.findMany({
      where: {
        conversationId,
        senderType: "SYSTEM",
        id: { startsWith: "spx_event_" },
      },
      orderBy: MSG_ORDER,
      take: 200,
    }),
  ]);
  const mergedRows = [...rows.reverse()];
  const seenRowIds = new Set(mergedRows.map((m: any) => m.id));
  for (const m of systemRows as any[]) {
    if (!seenRowIds.has(m.id)) mergedRows.push(m);
  }
  mergedRows.sort(
    (a: any, b: any) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
      Number(a.seq || 0) - Number(b.seq || 0)
  );
  return mergedRows.map((m: any) => toMessage(m));
}

/**
 * Tim kiem hoi thoai tren server — theo ten/SDT khach, doan tin cuoi,
 * hoac SDT nam trong tin nhan.
 *
 * O tim kiem o Hop thu chi loc danh sach DA TAI o client (initial load
 * chi top 100 hoi thoai moi nhat + 20 binh luan moi nhat) nen hoi thoai
 * ngay 04-05/12 nam sau do rat xa khong bao gio tim thay bang o tim.
 * Ham nay hoi thang kho du lieu nen tim duoc ca hoi thoai cu.
 *
 * Khop ca SDT trong tin nhan (detectedPhones / noi dung tin) de tim
 * duoc hoi thoai binh luan cua nguoi binh luan thu 2 tro di tren cung
 * 1 bai: khach bai viet fb_post_* chi giu SDT cua nguoi binh luan dau
 * tien, don cua nguoi sau thuoc khach fb_phone_<sdt> rieng nen tim
 * theo ten/SDT tren hoi thoai khong bao gio ra.
 */
export async function searchConversations(
  query: string,
  limit = 50
): Promise<ConversationsDelta> {
  const prisma = getPrisma();
  const q = (query || "").trim();
  const qDigits = q.replace(/\D/g, "");
  const or: any[] = [
    { customer: { name: { contains: q, mode: "insensitive" } } },
    { snippet: { contains: q, mode: "insensitive" } },
    { adOrPostTitle: { contains: q, mode: "insensitive" } },
  ];
  if (/quảng cáo|quang cao|\bads?\b|dark post/i.test(q)) {
    or.push({ sourceKind: { in: ["ad_comment", "dark_post_comment"] } });
  }
  if (/bình luận|binh luan|comment/i.test(q)) {
    or.push({ sourceKind: { in: ["comment", "ad_comment", "dark_post_comment"] } });
  }
  if (qDigits.length >= 3) {
    or.push({ customer: { phone: { contains: qDigits } } });
    // SDT trong tin nhan: khop chinh xac phan tu trong mang
    // detectedPhones (so day du 10 so) + khop chuoi trong noi dung tin
    // (phong khi khach go SDT kem dau cham/gach noi).
    or.push({ messages: { some: { detectedPhones: { has: qDigits } } } });
    or.push({ messages: { some: { content: { contains: qDigits } } } });
    // Dang 9 so cuoi (bo dau 0 / bo 84): bat ca truong hop go thieu dau.
    if (qDigits.length >= 9) {
      const last9 = qDigits.slice(-9);
      if (last9 !== qDigits) {
        or.push({ customer: { phone: { contains: last9 } } });
        or.push({ messages: { some: { detectedPhones: { has: last9 } } } });
      }
    }
  }
  const convs = await prisma.conversation.findMany({
    where: { OR: or },
    include: CONV_INCLUDE,
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    take: clampLimit(limit, 50, 100),
  });
  const customers: Record<string, Customer> = {};
  for (const c of convs) {
    if (c.customer) customers[c.customer.id] = toCustomer(c.customer);
  }
  return {
    serverTime: Date.now(),
    conversations: convs.map((c: any) => toConversation(c)),
    messages: {},
    customers,
    deletedConversationIds: [],
  };
}

/** Tat ca khach (dung cho trang Khach hang) — khong kem tin nhan. */
export async function getAllCustomers(): Promise<Customer[]> {
  const prisma = getPrisma();
  const rows = await prisma.customer.findMany({ orderBy: { updatedAt: "desc" } });
  return rows.map((c: any) => toCustomer(c));
}

// ---------------------------------------------------------------------------
// Helper dung chung: tim hoi thoai hien co (page id / legacy id / customer)
// ---------------------------------------------------------------------------
async function findExistingConversation(
  prisma: any,
  pageConvId: string,
  legacyConvId: string,
  customerId: string,
  pageId = ""
): Promise<any | null> {
  // Chi tim theo id hoi thoai cua dung Trang (+ legacy). KHONG tim
  // theo customerId don le: cung khach co the noi chuyen voi nhieu
  // Trang / co hoi thoai binh luan, chon bua 1 dong se gan tin vao
  // sai Trang/channel.
  const rows = await prisma.conversation.findMany({
    where: { id: { in: [pageConvId, legacyConvId] } },
    include: CONV_INCLUDE,
  });
  const identity = pageId
    ? pageConversationIdentity(pageId, customerId.replace(/^fb_cust_/, ""))
    : { pageConvId, legacyConvId, customerId, channelId: "" };
  return pickPageConversation(rows, identity);
}

/**
 * Gop hoi thoai legacy (fb_conv_<psid>) ve dang page (fb_conv_<page>_<psid>):
 * chuyen tin + tag sang hoi thoai moi roi xoa hoi thoai cu.
 * Tra ve id hoi thoai se dung (pageConvId neu da gop, neu khong thi id cu).
 */
async function mergeLegacyConversation(
  prisma: any,
  legacy: any,
  pageConvId: string
): Promise<string> {
  if (!legacy || legacy.id === pageConvId) return legacy?.id || pageConvId;
  const target = await prisma.conversation.findUnique({
    where: { id: pageConvId },
    include: { tags: true },
  });
  if (!target) {
    // Doi ten hoi thoai cu thanh id moi (giu nguyen noi dung/tag/tin).
    await prisma.conversation.update({
      where: { id: legacy.id },
      data: { id: pageConvId },
    });
    return pageConvId;
  }
  // Da co hoi thoai moi: chuyen tin + tag tu cu sang moi, xoa cu.
  await prisma.message.updateMany({
    where: { conversationId: legacy.id },
    data: { conversationId: pageConvId },
  });
  for (const t of legacy.tags || []) {
    await prisma.conversationTag.upsert({
      where: {
        conversationId_tagId: { conversationId: pageConvId, tagId: t.tagId },
      },
      create: { conversationId: pageConvId, tagId: t.tagId },
      update: {},
    });
  }
  await prisma.conversation.delete({ where: { id: legacy.id } });
  return pageConvId;
}

/** Seq tiep theo trong 1 hoi thoai (max seq + 1). */
async function nextSeq(prisma: any, conversationId: string): Promise<number> {
  const last = await prisma.message.findFirst({
    where: { conversationId },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
  return (last?.seq ?? -1) + 1;
}

function uiAvatar(name: string, bg = "0284c7"): string {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=${bg}&color=ffffff&size=128&bold=true`;
}

// Meta chan doc profile theo PSID (loi 100/33, ke ca khach da co ten
// that) khi app chua co Business Asset User Profile Access. Ten that
// van lay duoc hop le tu participants/from cua hoi thoai Graph theo
// PSID bang quyen pages_messaging da duyet — day la nguon ten chinh,
// profile PSID chi la du phong.
async function resolveCustomerNameViaConversation(
  pageId: string,
  pageAccessToken: string | undefined,
  psid: string
): Promise<string | null> {
  if (!pageAccessToken || !pageId || !psid) return null;
  try {
    const raw = await metaClient.getConversationByUserId(pageId, pageAccessToken, psid, 5);
    return raw ? customerNameFromRawConversation(raw, pageId) : null;
  } catch {
    return null;
  }
}


const pendingReadKey = (pageId: string, psid: string) =>
  `fb_pending_read_${pageId}_${psid}`;

async function applyPendingReadWatermark(
  prisma: any,
  pageId: string,
  psid: string,
  conversationId: string
): Promise<void> {
  const key = pendingReadKey(pageId, psid);
  const row = await prisma.appConfig.findUnique({ where: { key } }).catch(() => null);
  const watermark = Number(row?.value || 0);
  if (!watermark) return;
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { lastReadAt: true },
  });
  if (!conv) return;
  const prev = conv.lastReadAt ? conv.lastReadAt.getTime() : 0;
  if (watermark > prev) {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { lastReadAt: new Date(watermark) },
    });
  }
  await prisma.appConfig.delete({ where: { key } }).catch(() => {});
}

/**
 * Dam bao Channel + Conversation ton tai TRUOC khi chen Message
 * (khoa ngoai messages_conversationId_fkey), gan dung Trang/channel/
 * customer cua su kien. Tra ve true neu hoi thoai moi duoc tao o day.
 */
async function ensureConversationRow(
  prisma: any,
  opts: {
    conversationId: string;
    channelId: string;
    pageId: string;
    pageName: string;
    pageAvatar?: string;
    pageAccessToken?: string;
    customerId: string;
    snippet?: string;
    lastMessageAt?: Date;
  }
): Promise<boolean> {
  await prisma.channel.upsert({
    where: { id: opts.channelId },
    create: {
      id: opts.channelId,
      type: "FACEBOOK_PAGE",
      name: opts.pageName || "Fanpage Facebook",
      externalId: opts.pageId,
      avatar: opts.pageAvatar || "",
      accessToken: opts.pageAccessToken || "",
      isConnected: true,
      isCombined: true,
    },
    update: {},
  });
  const existing = await prisma.conversation.findUnique({
    where: { id: opts.conversationId },
    select: { id: true, channelId: true, customerId: true },
  });
  if (existing) {
    if (existing.channelId !== opts.channelId || existing.customerId !== opts.customerId) {
      await prisma.conversation.update({
        where: { id: opts.conversationId },
        data: { channelId: opts.channelId, customerId: opts.customerId },
      });
    }
    return false;
  }
  await prisma.conversation.upsert({
    where: { id: opts.conversationId },
    create: {
      id: opts.conversationId,
      channelId: opts.channelId,
      customerId: opts.customerId,
      assignedToName: "Sale Trực Tuyến",
      status: "OPEN",
      snippet: opts.snippet || "Hội thoại Facebook",
      lastMessageAt: opts.lastMessageAt || new Date(),
      unreadCount: 0,
      hasPhone: false,
      hasOrder: false,
      isAiAgentActive: false,
    },
    update: {},
  });
  return true;
}

async function attachDefaultTags(prisma: any, conversationId: string, tagIds: string[]) {
  const valid = await prisma.tag.findMany({
    where: { id: { in: tagIds } },
    select: { id: true },
  }).catch(() => []);
  for (const t of valid) {
    await prisma.conversationTag.upsert({
      where: { conversationId_tagId: { conversationId, tagId: t.id } },
      create: { conversationId, tagId: t.id },
      update: {},
    });
  }
}

/**
 * Ghi nhan loi webhook ben vung (AppConfig) de doi chieu/retry thay vi
 * chi log roi tra EVENT_RECEIVED gia. Khong chua noi dung tin/secret.
 */
export async function recordWebhookIngestError(detail: {
  pageId?: string;
  kind: string;
  messageId?: string;
  error: string;
}): Promise<void> {
  const prisma = getPrisma();
  const key = "fb_webhook_last_error";
  const value = JSON.stringify({
    at: new Date().toISOString(),
    pageId: detail.pageId || "",
    kind: detail.kind,
    messageId: detail.messageId || "",
    error: String(detail.error || "").slice(0, 300),
  });
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

/**
 * Xu ly khi co tin nhan Webhook gui den tu Facebook
 */
export async function handleIncomingWebhookMessage(event: {
  pageId: string;
  senderPsid: string;
  recipientId: string;
  messageId: string;
  text?: string;
  attachments?: MessageAttachment[];
  timestamp: number;
  replyTo?: MessageReplySnapshot;
}) {
  const prisma = getPrisma();
  const config = await getFbWebhookConfig();

  const identity = pageConversationIdentity(event.pageId, event.senderPsid);
  const { pageConvId, legacyConvId, customerId } = identity;
  const pageCfg = (config.connectedPages || []).find((p) => p.pageId === event.pageId);
  const pageAccessToken = pageCfg?.pageAccessToken || (config.pageId === event.pageId ? config.pageAccessToken : undefined);
  const pageName = pageCfg?.pageName || (config.pageId === event.pageId ? config.pageName : undefined) || "Fanpage Facebook";
  const pageAvatar = pageCfg?.pageAvatar || (config.pageId === event.pageId ? config.pageAvatar : undefined);

  // Chi tim hoi thoai cua dung Trang nay (id page/legacy), khong tim
  // theo customerId don le (mo ho giua cac Trang/binh luan).
  const convRows = await prisma.conversation.findMany({
    where: { id: { in: [pageConvId, legacyConvId] } },
    select: { id: true, channelId: true, customerId: true, unreadCount: true, staffReadAt: true, lastMessageAt: true },
  });
  let existingConv = pickPageConversation(convRows, identity);
  let conversationId = existingConv ? existingConv.id : pageConvId;
  if (existingConv && existingConv.id === legacyConvId && legacyConvId !== pageConvId) {
    conversationId = await mergeLegacyConversation(prisma, existingConv, pageConvId);
    existingConv = { ...existingConv, id: conversationId };
  }
  // Webhook Meta/Worker co the gui lai cung mot tin. Tin da co trong kho
  // thi dung ngay: khong cong unread, khong ghi de snippet/lastMessageAt.
  if (event.messageId) {
    const duplicate = await prisma.message.findUnique({
      where: { id: event.messageId },
      select: { id: true, conversationId: true, replyToExternalMsgId: true },
    });
    if (duplicate) {
      if (event.replyTo?.externalMsgId && !duplicate.replyToExternalMsgId) {
        await prisma.message.update({
          where: { id: duplicate.id },
          data: await replyFieldsFor(prisma, duplicate.conversationId, event.replyTo),
        }).catch(() => {});
      }
      return {
        conversationId: duplicate.conversationId,
        customerId,
        messageId: duplicate.id,
        duplicate: true,
      };
    }
  }

  // 1. Kiem tra / Khoi tao Customer
  let customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer || isPlaceholderCustomerName(customer.name)) {
    let customerName = realCustomerName(customer?.name) || `Khách Facebook (${event.senderPsid.slice(-4)})`;
    let customerAvatar = customer?.avatar || uiAvatar(customerName);
    if (pageAccessToken) {
      try {
        const profile = await metaClient.getUserProfile(event.senderPsid, pageAccessToken);
        const profileName = profileDisplayName(profile);
        if (profileName) {
          customerName = profileName;
          customerAvatar = profile.profile_pic || uiAvatar(customerName);
        }
      } catch {
        // Facebook fallback
      }
      if (!realCustomerName(customerName)) {
        const convName = await resolveCustomerNameViaConversation(
          event.pageId,
          pageAccessToken,
          event.senderPsid
        );
        if (convName) {
          customerName = convName;
          customerAvatar = uiAvatar(customerName);
        }
      }
    }
    if (customer && realCustomerName(customerName)) {
      customer = await prisma.customer.update({
        where: { id: customerId },
        data: {
          name: customerName,
          avatar: customerAvatar,
          fbProfileUrl: `https://www.facebook.com/search/people/?q=${encodeURIComponent(customerName)}`,
        },
      });
    } else if (!customer) {
    customer = await prisma.customer.upsert({
      where: { id: customerId },
      create: {
        id: customerId,
        name: customerName,
        phone: null,
        carrier: "Khác",
        avatar: customerAvatar,
        fbUserPsid: event.senderPsid,
        fbProfileUrl: `https://www.facebook.com/search/people/?q=${encodeURIComponent(customerName || "Khách Hàng Facebook")}`,
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: null,
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      },
        update: {},
      });
    }
  }

  if (!customer) {
    customer = await prisma.customer.findUniqueOrThrow({ where: { id: customerId } });
  }

  // Boc tach SDT & Dia chi tu dong
  const phones = extractPhonesFromText(event.text || "");
  const parsedAddress = parseVietnameseAddress(event.text || "");
  const customerPatch: any = {};
  if (phones.length > 0 && !customer.phone) {
    customerPatch.phone = phones[0];
    customerPatch.carrier = detectCarrier(phones[0]) as TelecomCarrier;
  }
  // Địa chỉ khách gửi chỉ lưu trên tin nhắn (detectedAddress) làm ứng
  // viên cho form tạo/sửa đơn. Không ghi vào hồ sơ khách: tránh địa chỉ
  // đầu tiên thắng mãi và tránh tự thay địa chỉ mặc định đã xác nhận.
  if (Object.keys(customerPatch).length > 0) {
    customer = await prisma.customer.update({
      where: { id: customerId },
      data: customerPatch,
    });
  }

  // 2. Tao tin nhan moi (dedupe theo id = messageId)
  const normalizedAttachments = normalizeMessageAttachments(event.attachments);
  const defaultText =
    event.text ||
    (normalizedAttachments.length > 0
      ? attachmentPlaceholder(normalizedAttachments[0])
      : "Tin nhắn Facebook");
  const msgTime = new Date(event.timestamp || Date.now());
  // Conversation (dung Page/channel/customer) phai ton tai TRUOC tin.
  const createdConvHere = await ensureConversationRow(prisma, {
    conversationId,
    channelId: identity.channelId,
    pageId: event.pageId,
    pageName,
    pageAvatar,
    pageAccessToken,
    customerId,
    snippet: defaultText,
    lastMessageAt: msgTime,
  });
  const seq = await nextSeq(prisma, conversationId);
  const newMessage = await prisma.message.upsert({
    where: { id: event.messageId || `msg_${Date.now()}` },
    create: {
      id: event.messageId || `msg_${Date.now()}`,
      conversationId,
      senderType: "CUSTOMER",
      senderName: customer.name,
      content: defaultText,
      attachments: normalizedAttachments.length > 0 ? toJsonValue(normalizedAttachments) : Prisma.DbNull,
      seq,
      isPhoneDetected: phones.length > 0,
      detectedPhones: phones,
      detectedAddress: parsedAddress ? JSON.stringify(parsedAddress) : null,
      externalMsgId: event.messageId || null,
      ...(await replyFieldsFor(prisma, conversationId, event.replyTo)),
      isRead: false,
      createdAt: msgTime,
    },
    update: {},
  });

  // 3. Cap nhat Hoi thoai (da dam bao ton tai o tren; giu
  // tag/assignedTo/hasOrder/lastReadAt cu).
  const tagIds = ["tag-1"];
  if (phones.length > 0) tagIds.push("tag-2");
  const isLatestMessage =
    !existingConv?.lastMessageAt || msgTime.getTime() >= existingConv.lastMessageAt.getTime();
  const convData: any = {
    ...(isLatestMessage
      ? {
          snippet: defaultText,
          lastMessageAt: msgTime,
          lastMessageSenderType: "CUSTOMER",
        }
      : {}),
    unreadCount: createdConvHere && !existingConv
      ? 1
      : nextUnreadCount({
          existingUnreadCount: existingConv?.unreadCount || 0,
          staffReadAt: existingConv?.staffReadAt,
          previousLastMessageAt: existingConv?.lastMessageAt,
          insertedCustomerMessageTimes: [msgTime],
        }),
    hasPhone: Boolean(customer.phone),
  };
  await prisma.conversation.update({ where: { id: conversationId }, data: convData });
  if (createdConvHere && !existingConv) {
    await attachDefaultTags(prisma, conversationId, tagIds);
  }

  await applyPendingReadWatermark(
    prisma,
    event.pageId,
    event.senderPsid,
    conversationId
  ).catch(() => {});

  // Tu tao don khi khach gui SDT (chi tin moi that — ham tu chan tin cu
  // qua moc thoi gian, de backfill/dong bo lich su khong sinh don oat).
  if (phones.length > 0) {
    const autoRes = await maybeCreateOrderFromPhone({
      customerId,
      customerName: customer.name,
      phoneRaw: phones[0],
      conversationId,
      pageId: event.pageId,
      messageCreatedAt: msgTime,
      source: "facebook",
    });

    if (!autoRes.created && autoRes.reason) {
      if (autoRes.reason === "old-message") {
        const delayMin = Math.round((Date.now() - msgTime.getTime()) / 60000);
        console.log(`[auto-order] bo qua tin cu: khach ${customerId}, gui luc ${msgTime.toISOString()}, xu ly luc ${new Date().toISOString()}, tre ${delayMin} phut`);
      } else {
        console.log(`[auto-order] khong tao don: khach ${customerId}, ly do ${autoRes.reason}`);
      }
    }
  }

  if (phones.length === 0) {
    await maybeCreateRepeatOrderForConversation(conversationId);
  }

  // Ghi moc "tin ve qua webhook push" (AppConfig) de endpoint
  // /api/cron/webhook-health kiem tra sang hom sau xem Meta co day
  // tin thang ve app hay khong. Chi ghi vet, khong bao gio nem loi
  // (neu ghi moc that bai thi tin nhan van xu ly xong o tren).
  try {
    await prisma.appConfig.upsert({
      where: { key: "fb_webhook_last_push_at" },
      create: { key: "fb_webhook_last_push_at", value: new Date().toISOString() },
      update: { value: new Date().toISOString() },
    });
  } catch {
    // Bo qua.
  }

  return { conversationId, customerId, messageId: newMessage.id };
}

/**
 * Luu tin nhan do nhan vien gui tu app vao kho ngay sau khi Meta nhan.
 * Luu bang message_id that cua Meta de lan dong bo sau trung id thi khong nhan doi.
 */
export async function appendSentFacebookMessage(opts: {
  pageId: string;
  pageName: string;
  recipientPsid: string;
  messageId: string;
  text: string;
  attachments?: MessageAttachment[];
  timestamp?: number;
  replyTo?: MessageReplySnapshot;
}) {
  const prisma = getPrisma();
  const identity = pageConversationIdentity(opts.pageId, opts.recipientPsid);
  const { customerId, pageConvId, legacyConvId } = identity;

  const convRows = await prisma.conversation.findMany({
    where: { id: { in: [pageConvId, legacyConvId] } },
    select: { id: true, channelId: true, customerId: true },
  });
  let existingConv = pickPageConversation(convRows, identity);
  let conversationId = existingConv ? existingConv.id : pageConvId;
  if (existingConv && existingConv.id === legacyConvId && legacyConvId !== pageConvId) {
    conversationId = await mergeLegacyConversation(prisma, existingConv, pageConvId);
    existingConv = { ...existingConv, id: conversationId };
  }

  // Echo gui lai (webhook + Worker + dong bo Graph) khong duoc day
  // snippet/lastMessageAt len lan nua va khong bao gio doi unread.
  const duplicateEcho = await prisma.message.findUnique({
    where: { id: opts.messageId },
    select: { id: true, conversationId: true, replyToExternalMsgId: true },
  });
  if (duplicateEcho) {
    if (opts.replyTo?.externalMsgId && !duplicateEcho.replyToExternalMsgId) {
      await prisma.message.update({
        where: { id: duplicateEcho.id },
        data: await replyFieldsFor(prisma, duplicateEcho.conversationId, opts.replyTo),
      }).catch(() => {});
    }
    return { conversationId: duplicateEcho.conversationId, messageId: duplicateEcho.id };
  }
  const msgTime = new Date(opts.timestamp || Date.now());
  const normalizedAttachments = normalizeMessageAttachments(opts.attachments);
  // Customer + Channel + Conversation (dung Trang) truoc Message:
  // echo cua hoi thoai chua tung co trong kho truoc day chen tin vao
  // conversationId khong ton tai (loi khoa ngoai / tin mo coi).
  const existingEchoCustomer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { name: true, avatar: true },
  });
  let echoCustomerName = realCustomerName(existingEchoCustomer?.name);
  if (!echoCustomerName) {
    const echoConfig = await getFbWebhookConfig().catch(() => null);
    const echoPageCfg = (echoConfig?.connectedPages || []).find((p) => p.pageId === opts.pageId);
    const echoToken =
      echoPageCfg?.pageAccessToken ||
      (echoConfig?.pageId === opts.pageId ? echoConfig?.pageAccessToken : undefined);
    echoCustomerName = await resolveCustomerNameViaConversation(
      opts.pageId,
      echoToken,
      opts.recipientPsid
    );
    if (echoCustomerName && existingEchoCustomer) {
      await prisma.customer.update({
        where: { id: customerId },
        data: {
          name: echoCustomerName,
          avatar:
            !existingEchoCustomer.avatar || existingEchoCustomer.avatar.includes("ui-avatars.com")
              ? uiAvatar(echoCustomerName)
              : existingEchoCustomer.avatar,
          fbProfileUrl: `https://www.facebook.com/search/people/?q=${encodeURIComponent(echoCustomerName)}`,
        },
      }).catch(() => {});
    }
  }
  await prisma.customer.upsert({
    where: { id: customerId },
    create: {
      id: customerId,
      name: echoCustomerName || `Khách Facebook (${opts.recipientPsid.slice(-4)})`,
      phone: null,
      carrier: "Khác",
      avatar: uiAvatar(echoCustomerName || `Khách Facebook (${opts.recipientPsid.slice(-4)})`),
      fbUserPsid: opts.recipientPsid,
      province: "",
      district: "",
      ward: "",
      detailAddress: "",
      fullAddress: null,
      totalOrders: 0,
      totalSpent: 0,
      returnRate: 0,
      isBlacklisted: false,
    },
    update: {},
  });
  await ensureConversationRow(prisma, {
    conversationId,
    channelId: identity.channelId,
    pageId: opts.pageId,
    pageName: opts.pageName,
    customerId,
    snippet: opts.text,
    lastMessageAt: msgTime,
  });
  const seq = await nextSeq(prisma, conversationId);
  const [saved] = await Promise.all([
    prisma.message.upsert({
      where: { id: opts.messageId },
      create: {
        id: opts.messageId,
        conversationId,
        senderType: "AGENT",
        senderName: opts.pageName || "Sale",
        content: opts.text,
        attachments: normalizedAttachments.length > 0 ? toJsonValue(normalizedAttachments) : Prisma.DbNull,
        seq,
        isPhoneDetected: false,
        detectedPhones: [],
        externalMsgId: opts.messageId,
        ...(await replyFieldsFor(prisma, conversationId, opts.replyTo)),
        isRead: false,
        createdAt: msgTime,
      },
      update: {},
    }),
    prisma.conversation.update({
      where: { id: conversationId },
      data: {
        snippet: opts.text,
        lastMessageAt: msgTime,
        lastAgentMessageAt: new Date(opts.timestamp || Date.now()),
        lastMessageSenderType: "AGENT",
      },
    }),
  ]);

  return { conversationId, messageId: saved.id };
}

/**
 * Cap nhat moc "khach da doc" cho hoi thoai (tu event messaging_reads).
 * Chi tang, khong bao gio lui. updatedAt doi de delta poll lan toi UI;
 * lastMessageAt/snippet/unread khong doi nen hoi thoai khong nhay len dau.
 */
export async function markConversationRead(opts: {
  pageId: string;
  readerPsid: string;
  watermark: number;
}): Promise<{ conversationId: string; lastReadAt: number; pending?: boolean } | null> {
  const prisma = getPrisma();
  const customerId = `fb_cust_${opts.readerPsid}`;
  const pageConvId = `fb_conv_${opts.pageId}_${opts.readerPsid}`;
  const legacyConvId = `fb_conv_${opts.readerPsid}`;
  const conv = await findExistingConversation(prisma, pageConvId, legacyConvId, customerId, opts.pageId);
  if (!conv) {
    // Read event co the den truoc khi Graph dong bo tao hoi thoai. Luu
    // watermark cho thay vi bo mat; handleIncoming/merge Graph se ap lai.
    const key = pendingReadKey(opts.pageId, opts.readerPsid);
    const row = await prisma.appConfig.findUnique({ where: { key } });
    const next = Math.max(Number(row?.value || 0), opts.watermark);
    await prisma.appConfig.upsert({
      where: { key },
      create: { key, value: String(next) },
      update: { value: String(next) },
    });
    return { conversationId: "", lastReadAt: next, pending: true };
  }
  const prev = conv.lastReadAt ? conv.lastReadAt.getTime() : 0;
  const next = Math.max(prev, opts.watermark);
  if (next > prev) {
    await prisma.conversation.update({
      where: { id: conv.id },
      data: { lastReadAt: new Date(next) },
    });
  }
  await prisma.appConfig
    .delete({ where: { key: pendingReadKey(opts.pageId, opts.readerPsid) } })
    .catch(() => {});
  return { conversationId: conv.id, lastReadAt: next };
}

// ---------------------------------------------------------------------------
// Dong bo tu Meta Graph API (giu nguyen cach goi Meta, chi doi cho merge)
// ---------------------------------------------------------------------------
// Tach text that tu template attachment (vd thong bao SPX dang button
// template: Graph tra truong message rong, text that nam trong
// payload.text; generic template thi text nam trong elements).
function extractTemplateText(att: any): string {
  const p = att?.payload;
  if (!p) return "";
  if (typeof p.text === "string" && p.text.trim()) return p.text.trim();
  if (Array.isArray(p.elements)) {
    const parts = p.elements
      .map((el: any) => [el?.title, el?.subtitle].filter(Boolean).join(" — "))
      .filter(Boolean);
    if (parts.length > 0) return parts.join("\n");
  }
  if (typeof p.title === "string" && p.title.trim()) return p.title.trim();
  return "";
}

// Bo dau tieng Viet de nhan tu khoa trang thai van chuyen (phong SPX gui
// text khong dau).
function stripAccents(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

// Rut gon text thong bao van chuyen thanh trang thai ngan de xem nhanh
// (vd "Da giao thanh cong (SPXVN...)"). Chi rut gon khi nhan ra tu khoa
// giao hang; template khac giu nguyen text day du.
export function shortenShippingStatus(text: string): string {
  const t = stripAccents(text);
  let status = "";
  if (/giao (hang )?khong thanh cong|giao that bai|khong giao duoc/.test(t)) status = "Giao hàng không thành công";
  else if (/giao thanh cong|da giao hang/.test(t)) status = "Đã giao thành công";
  else if (/\bhuy\b/.test(t)) status = "Đơn đã hủy";
  else if (/hoan hang|tra hang/.test(t)) status = "Đang hoàn hàng";
  else if (/da lay hang|shipper da lay|da nhan hang/.test(t)) status = "Đã lấy hàng";
  else if (/chuan bi giao|chuyen toi buu cuc|da toi buu cuc|dang giao hang/.test(t)) status = "Đang giao hàng";
  else if (/dang van chuyen|dang tren duong/.test(t)) status = "Đang vận chuyển";
  if (!status) return text;
  const code = text.match(/SPXVN[0-9A-Z]+/i)?.[0];
  return code ? `${status} (${code.toUpperCase()})` : status;
}

export async function mergeRawConversation(
  prisma: any,
  page: { pageId: string; pageName: string; pageAccessToken?: string },
  raw: any
): Promise<void> {
  const participants = raw.participants?.data || [];
  const customerPart = participants.find((p: any) => p.id !== page.pageId) || participants[0];

  const customerPsid = customerPart ? customerPart.id : raw.id;
  const identity = pageConversationIdentity(page.pageId, customerPsid);
  const { legacyConvId, pageConvId, customerId } = identity;

  // Phai doc trang thai da doc/chua doc that cua hoi thoai. Truoc day chi
  // select id nen snippet/unreadCount/updatedAt deu undefined, phep so
  // "tin moi" luon dung va unread bi ghi de bang raw.unread_count cua
  // Facebook — doc trong OmniCRM khong danh dau da doc tren Facebook nen
  // dong bo lai la hoi thoai thanh chua doc.
  const convRows = await prisma.conversation.findMany({
    where: { id: { in: [pageConvId, legacyConvId] } },
    select: {
      id: true,
      channelId: true,
      customerId: true,
      snippet: true,
      unreadCount: true,
      staffReadAt: true,
      lastMessageAt: true,
      updatedAt: true,
      hasPhone: true,
      lastMessageSenderType: true,
      lastAgentMessageAt: true,
    },
  });
  let existingConv = pickPageConversation(convRows, identity);
  let conversationId = existingConv ? existingConv.id : pageConvId;
  if (existingConv && existingConv.id === legacyConvId && legacyConvId !== pageConvId) {
    conversationId = await mergeLegacyConversation(prisma, existingConv, pageConvId);
    existingConv = { ...existingConv, id: conversationId };
  }

  let customer = await prisma.customer.findUnique({ where: { id: customerId } });
  let resolvedName =
    customerNameFromRawConversation(raw, page.pageId) || realCustomerName(customer?.name);
  if (!resolvedName && page.pageAccessToken) {
    try {
      const profile = await metaClient.getUserProfile(customerPsid, page.pageAccessToken);
      resolvedName = profileDisplayName(profile);
    } catch {
      // Meta chua cap quyen doc profile: giu placeholder, lan sau sua tiep.
    }
  }
  const customerName = resolvedName || "Khách Hàng Facebook";
  const fbThreadUrl = raw.link ? `https://www.facebook.com${raw.link}` : undefined;
  const fbProfileUrl = resolvedName
    ? `https://www.facebook.com/search/people/?q=${encodeURIComponent(resolvedName)}`
    : customer?.fbProfileUrl || null;
  const cleanAvatar = uiAvatar(customerName);

  if (!customer) {
    customer = await prisma.customer.upsert({
      where: { id: customerId },
      create: {
        id: customerId,
        name: customerName,
        phone: null,
        carrier: "Khác",
        avatar: cleanAvatar,
        fbUserPsid: customerPsid,
        fbProfileUrl,
        fbThreadUrl: fbThreadUrl || null,
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: null,
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      },
      update: {},
    });
  } else {
    const patch: any = {};
    if (resolvedName && isPlaceholderCustomerName(customer.name)) {
      patch.name = resolvedName;
    }
    if (resolvedName && (!customer.avatar || customer.avatar.includes("ui-avatars.com"))) {
      patch.avatar = cleanAvatar;
    }
    // Khong ghi de link truc tiep Extension da giai ma bang link tim kiem,
    // va khong xoa fbThreadUrl khi Graph khong tra link lan nay — mat hai
    // khoa nay la avatar khach moi khong khop duoc vao ho so.
    const hasDirectProfile =
      customer.fbGlobalUid ||
      (customer.fbProfileUrl && !customer.fbProfileUrl.includes("search/people"));
    if (resolvedName && !hasDirectProfile && customer.fbProfileUrl !== fbProfileUrl) {
      patch.fbProfileUrl = fbProfileUrl;
    }
    if (fbThreadUrl && customer.fbThreadUrl !== fbThreadUrl) {
      patch.fbThreadUrl = fbThreadUrl;
    }
    if (Object.keys(patch).length > 0) {
      customer = await prisma.customer.update({ where: { id: customerId }, data: patch });
    }
  }

  // Dam bao hoi thoai ton tai TRUOC khi chen tin (khoa ngoai
  // messages_conversationId_fkey). Truoc day tin duoc chen truoc, hoi thoai
  // moi tao sau -> hoi thoai moi tu Meta lam ca lan Dong bo loi 500.
  // Tao ban ghi toi thieu o day; cap nhat day du o cuoi ham.
  let createdConvHere = false;
  if (!existingConv) {
    await prisma.channel.upsert({
      where: { id: `fb_${page.pageId}` },
      create: {
        id: `fb_${page.pageId}`,
        type: "FACEBOOK_PAGE",
        name: page.pageName,
        externalId: page.pageId,
        avatar: "",
        accessToken: "",
        isConnected: true,
        isCombined: true,
      },
      update: {},
    });
    await prisma.conversation.upsert({
      where: { id: conversationId },
      create: {
        id: conversationId,
        channelId: `fb_${page.pageId}`,
        customerId,
        assignedToName: "Sale Trực Tuyến",
        status: "OPEN",
        snippet: raw.snippet || "Hội thoại Facebook",
        lastMessageAt: new Date(raw.updated_time || new Date().toISOString()),
        unreadCount: raw.unread_count || 0,
        hasPhone: false,
        hasOrder: false,
        isAiAgentActive: false,
      },
      update: {},
    });
    createdConvHere = true;
  } else if (
    existingConv.channelId !== identity.channelId ||
    existingConv.customerId !== customerId
  ) {
    await ensureConversationRow(prisma, {
      conversationId,
      channelId: identity.channelId,
      pageId: page.pageId,
      pageName: page.pageName,
      pageAccessToken: page.pageAccessToken,
      customerId,
    });
  }

  // Xu ly cac tin nhan ben trong cuoc hoi thoai
  let rawMsgs = raw.messages?.data || [];
  let sortedMsgs = [...rawMsgs].reverse();
  // Doc tin da co theo lo (1 query thay cho 1 query/tin). Dong bo cham
  // la nguyen nhan watermark dung yen hon 1 ngay (07/12): moi hoi thoai
  // 25 tin tung ton 25 findUnique noi tiep tren pool Neon 5 ket noi.
  const rawMessageIds = sortedMsgs.map((m: any) => m.id).filter(Boolean);
  const existingMessageRows = rawMessageIds.length
    ? await prisma.message.findMany({
        where: { id: { in: rawMessageIds } },
        select: { id: true, content: true, attachments: true, replyToExternalMsgId: true },
      })
    : [];
  const existingMessageById = new Map<string, { id: string; content: string; attachments: unknown; replyToExternalMsgId?: string | null }>(existingMessageRows.map((m: any) => [m.id, m]));

  // Keo bu khoang trong tin nhan: danh sach hoi thoai chi nhung 25 tin
  // moi nhat. Neu giua hai lan Dong bo co hon 25 tin moi (vd AI Meta va
  // khach trao doi lien tuc), tin o giua roi khoi cua so 25 va khong bao
  // gio ve app (ca don 0125: tin "lay 2l toi 2l hanh" 13/12). Dau hieu:
  // cua so day 25 tin va tin cu nhat trong cua so chua co trong DB, trong
  // khi hoi thoai da ton tai tu truoc. Khi do doc tiep cac trang tin cu
  // hon cua dung hoi thoai nay cho toi khi cham tin da co trong DB
  // (toi da 4 trang = 100 tin de khong keo dai lan Dong bo).
  if (
    existingConv &&
    !createdConvHere &&
    rawMsgs.length >= 25 &&
    sortedMsgs.length > 0 &&
    !existingMessageById.has(sortedMsgs[0].id) &&
    raw.id &&
    page.pageAccessToken
  ) {
    try {
      let after: string | null = raw.messages?.paging?.cursors?.after || null;
      const older: any[] = [];
      for (let pageNo = 0; pageNo < 4; pageNo++) {
        const res = await metaClient.getConversationMessagesPage(
          raw.id,
          page.pageAccessToken,
          25,
          after
        );
        if (res.messages.length === 0) break;
        older.push(...res.messages);
        const olderIds = res.messages.map((m: any) => m.id).filter(Boolean);
        const knownRows = olderIds.length
          ? await prisma.message.findMany({
              where: { id: { in: olderIds } },
              select: { id: true, content: true, attachments: true, replyToExternalMsgId: true },
            })
          : [];
        for (const row of knownRows) existingMessageById.set(row.id, row);
        // Cham tin da co trong DB -> da noi lien khoang trong, dung lai.
        if (knownRows.length > 0) break;
        after = res.nextAfter;
        if (!after) break;
      }
      if (older.length > 0) {
        const seen = new Set(rawMsgs.map((m: any) => m.id));
        rawMsgs = [...rawMsgs, ...older.filter((m: any) => !seen.has(m.id))];
        sortedMsgs = [...rawMsgs].reverse();
      }
    } catch (e) {
      // Keo bu that bai thi merge cua so 25 nhu cu; lan Dong bo sau thu
      // lai (tin cu nhat trong cua so van chua co trong DB).
      console.error("[sync] keo bu tin cu that bai:", e);
    }
  }

  // Seq bat dau: tiep noi sau tin cuoi hien co.
  let seq = await nextSeq(prisma, conversationId);
  // Co chen tin moi that trong lan sync nay khong (de quyet dinh co can
  // cap nhat hoi thoai o cuoi ham hay khong).
  let insertedNewMessage = false;
  const insertedCustomerMessageTimes: Date[] = [];
  for (const m of sortedMsgs) {
    const isFromPage = m.from?.id === page.pageId;
    const msgId = m.id;

    const attachments: MessageAttachment[] = [];
    // Text that cua tin template (vd thong bao SPX): nam trong payload.
    let templateText = "";
    if (m.sticker) {
      attachments.push({ id: `sticker_${msgId}`, type: "STICKER", url: m.sticker });
    }
    if (m.attachments?.data && Array.isArray(m.attachments.data)) {
      for (const att of m.attachments.data) {
        const normalized = graphAttachmentToMessageAttachment(att, msgId);
        if (normalized) {
          attachments.push(normalized);
        } else if (att.type === "template" || att.payload) {
          // Tin template (vd thong bao SPX dang button template): Graph tra
          // message rong, text that nam trong payload.text.
          const t = extractTemplateText(att);
          if (t) templateText = templateText ? `${templateText}\n${t}` : t;
        }
      }
    }

    let msgText = m.message || "";
    // Uu tien text that trong template truoc nhan dan dinh kem;
    // thong bao van chuyen chi giu trang thai ngan de xem nhanh
    // (vd "Da giao thanh cong (SPXVN...)").
    if (!msgText && templateText) msgText = shortenShippingStatus(templateText);
    if (!msgText && attachments.length > 0) {
      msgText = attachmentPlaceholder(attachments[0]);
    } else if (!msgText) {
      msgText = "Tin nhắn Facebook";
    }

    // Tin khong co text thuong va khong co dinh kem trong embed (vd thong
    // bao template SPX: edge conversations khong tra payload) — doc lai
    // tin theo ID de lay text that tu attachment.payload.
    // Chi doc lai theo ID cho tin MOI. Tin placeholder da luu (vd SPX ma
    // Meta khong tra noi dung) neu doc lai moi lan merge se ton 1 lenh
    // Graph/tin/lan va lam watermark khong tien duoc; timeline da co the
    // he thong SPX rieng de hien trang thai giao hang.
    if (
      !existingMessageById.has(msgId) &&
      !m.message &&
      !templateText &&
      attachments.length === 0 &&
      page.pageAccessToken
    ) {
      try {
        const full = await metaClient.getMessageById(msgId, page.pageAccessToken);
        const fetchedText = typeof full?.message === "string" ? full.message : "";
        let fetchedTemplate = "";
        if (Array.isArray(full?.attachments?.data)) {
          for (const att of full.attachments.data) {
            const normalized = graphAttachmentToMessageAttachment(att, msgId);
            if (normalized) attachments.push(normalized);
            const t = extractTemplateText(att);
            if (t) fetchedTemplate = fetchedTemplate ? `${fetchedTemplate}\n${t}` : t;
          }
        }
        const realText = fetchedText || fetchedTemplate;
        if (realText) msgText = shortenShippingStatus(realText);
        else if (attachments.length > 0) msgText = attachmentPlaceholder(attachments[0]);
      } catch {
        // Doc lai tin theo ID that bai thi giu placeholder cu.
      }
    }

    const replyToMid = extractReplyToMid(m.reply_to);
    const replyToSnapshot = replyToMid
      ? {
          externalMsgId: replyToMid,
          content:
            extractReplyToText(m.reply_to) ||
            existingMessageById.get(replyToMid)?.content ||
            sortedMsgs.find((x: any) => x.id === replyToMid)?.message ||
            "",
        }
      : undefined;
    const createdAt = m.created_time ? new Date(m.created_time) : new Date();
    const exists = existingMessageById.get(msgId);
    if (exists) {
      const existingAttachments = normalizeMessageAttachments(exists.attachments);
      const attachmentsChanged =
        attachments.length > 0 &&
        JSON.stringify(existingAttachments) !== JSON.stringify(attachments);
      const placeholderContent = [
        "(Tệp hoặc hình ảnh đính kèm)",
        "Tin nhắn Facebook",
        "[Tệp đính kèm]",
        "[File âm thanh]",
      ].includes(exists.content);
      const replyMissing = Boolean(replyToSnapshot && !exists.replyToExternalMsgId);
      if (attachmentsChanged || placeholderContent || replyMissing) {
        await prisma.message.update({
          where: { id: msgId },
          data: {
            ...(attachmentsChanged ? { attachments: attachments as any } : {}),
            ...(placeholderContent ? { content: msgText } : {}),
            ...(replyMissing
              ? await replyFieldsFor(prisma, conversationId, replyToSnapshot)
              : {}),
          },
        });
      }
      continue;
    }

    const phones = !isFromPage ? extractPhonesFromText(msgText) : [];
    const addr = !isFromPage ? parseVietnameseAddress(msgText) : null;
    insertedNewMessage = true;
    if (!isFromPage) insertedCustomerMessageTimes.push(createdAt);
    existingMessageById.set(msgId, { id: msgId, content: msgText, attachments });
    await prisma.message.upsert({
      where: { id: msgId },
      create: {
        id: msgId,
        conversationId,
        senderType: isFromPage ? "AGENT" : "CUSTOMER",
        senderName: isFromPage ? page.pageName : customer.name,
        content: msgText,
        attachments: attachments.length > 0 ? (attachments as any) : null,
        seq: seq++,
        isPhoneDetected: phones.length > 0,
        detectedPhones: phones,
        detectedAddress: addr ? JSON.stringify(addr) : null,
        externalMsgId: msgId,
        ...(await replyFieldsFor(prisma, conversationId, replyToSnapshot)),
        isRead: false,
        createdAt,
      },
      update: {},
    });

    if (!isFromPage && msgText) {
      const custPatch: any = {};
      if (phones.length > 0 && !customer.phone) {
        custPatch.phone = phones[0];
        custPatch.carrier = detectCarrier(phones[0]) as TelecomCarrier;
      }
      // Như đường webhook: địa chỉ nằm trên tin nhắn làm ứng viên,
      // không ghi vào hồ sơ khách.
      if (Object.keys(custPatch).length > 0) {
        customer = await prisma.customer.update({ where: { id: customerId }, data: custPatch });
      }
    }

    // Tu tao don khi khach gui SDT (chi tin moi that — ham tu chan tin cu
    // qua moc thoi gian, de backfill/dong bo lich su khong sinh don oat).
    if (!isFromPage && phones.length > 0) {
      const autoRes = await maybeCreateOrderFromPhone({
        customerId,
        customerName: customer.name,
        phoneRaw: phones[0],
        conversationId,
        pageId: page.pageId,
        pageName: page.pageName,
        messageCreatedAt: createdAt,
        source: "facebook",
      });
      if (!autoRes.created && autoRes.reason) {
        if (autoRes.reason === "old-message") {
          const delayMin = Math.round((Date.now() - createdAt.getTime()) / 60000);
          console.log(`[auto-order] bo qua tin cu: khach ${customerId}, gui luc ${createdAt.toISOString()}, xu ly luc ${new Date().toISOString()}, tre ${delayMin} phut`);
        } else {
          console.log(`[auto-order] khong tao don tu tin ${msgId}: ${autoRes.reason}`);
        }
      }
    }
  }

  // Moc tin Trang gui moi nhat + ben gui tin cuoi.
  let latestAgentMs = 0;
  let lastSenderType: "CUSTOMER" | "AGENT" | undefined;
  if (rawMsgs.length > 0) {
    lastSenderType = rawMsgs[0]?.from?.id === page.pageId ? "AGENT" : "CUSTOMER";
    for (const m of rawMsgs) {
      if (m.from?.id === page.pageId && m.created_time) {
        const t = new Date(m.created_time).getTime();
        if (!Number.isNaN(t) && t > latestAgentMs) latestAgentMs = t;
      }
    }
  }

  const hasPhone = Boolean(customer.phone);
  const rawTimeStr = raw.updated_time || new Date().toISOString();
  const dateObj = new Date(rawTimeStr);

  // Hoi thoai da co: giu nguyen unread cua OmniCRM, chi cong tin khach
  // moi that chen trong lan dong bo nay va moi hon moc nhan vien da doc.
  // raw.unread_count cua Facebook chi dung khi hoi thoai xuat hien lan dau.
  const calculatedUnreadCount =
    existingConv && !createdConvHere
      ? nextUnreadCount({
          existingUnreadCount: existingConv.unreadCount,
          staffReadAt: existingConv.staffReadAt,
          previousLastMessageAt: existingConv.lastMessageAt,
          insertedCustomerMessageTimes,
        })
      : raw.unread_count || 0;

  const convData: any = {
    snippet:
      raw.snippet ||
      (await prisma.message.findFirst({
        where: { conversationId },
        orderBy: { seq: "desc" },
        select: { content: true },
      }))?.content ||
      "Hội thoại Facebook",
    lastMessageAt: dateObj,
    unreadCount: calculatedUnreadCount,
    hasPhone,
    lastMessageSenderType: lastSenderType ?? existingConv?.lastMessageSenderType ?? null,
    lastAgentMessageAt:
      Math.max(existingConv?.lastAgentMessageAt?.getTime() || 0, latestAgentMs) > 0
        ? new Date(Math.max(existingConv?.lastAgentMessageAt?.getTime() || 0, latestAgentMs))
        : existingConv?.lastAgentMessageAt ?? null,
  };
  // BO QUA cap nhat khi khong co gi thay doi: moi lan goi
  // prisma.conversation.update deu day @updatedAt len "bay gio", ke ca khi
  // khong co tin moi — lam danh sach hien gio sai (vd tin cuoi 22:53 hom
  // qua nhung danh sach hien 08:09 hom nay sau 1 lan Dong bo) va lam poll
  // delta tra ve hoi thoai khong co thay doi that. Chi bo qua khi hoi thoai
  // da co, khong chen tin moi, va moi truong se ghi deu giong het gia tri cu.
  if (existingConv && !createdConvHere && !insertedNewMessage) {
    const sameMs = (a: any, b: any) => (a ? new Date(a).getTime() : 0) === (b ? new Date(b).getTime() : 0);
    const isNoOp =
      convData.snippet === existingConv.snippet &&
      sameMs(convData.lastMessageAt, existingConv.lastMessageAt) &&
      convData.unreadCount === existingConv.unreadCount &&
      convData.hasPhone === existingConv.hasPhone &&
      (convData.lastMessageSenderType ?? null) === (existingConv.lastMessageSenderType ?? null) &&
      sameMs(convData.lastAgentMessageAt, existingConv.lastAgentMessageAt);
    if (isNoOp) return;
  }
  if (existingConv || createdConvHere) {
    // Giu lai trang thai do nhan vien dat (don/tag/phan cong/lastReadAt).
    // Hoi thoai vua tao truoc vong lap tin cung di duong cap nhat.
    await prisma.conversation.update({ where: { id: conversationId }, data: convData });
  } else {
    await prisma.channel.upsert({
      where: { id: `fb_${page.pageId}` },
      create: {
        id: `fb_${page.pageId}`,
        type: "FACEBOOK_PAGE",
        name: page.pageName,
        externalId: page.pageId,
        avatar: "",
        accessToken: "",
        isConnected: true,
        isCombined: true,
      },
      update: {},
    });
    await prisma.conversation.upsert({
      where: { id: conversationId },
      create: {
        id: conversationId,
        channelId: `fb_${page.pageId}`,
        customerId,
        assignedToName: "Sale Trực Tuyến",
        status: "OPEN",
        ...convData,
        hasOrder: false,
        isAiAgentActive: false,
      },
      update: {},
    });
  }
  await applyPendingReadWatermark(
    prisma,
    page.pageId,
    customerPsid,
    conversationId
  ).catch(() => {});
  // Tag chi gan khi tao moi (khong doi tag cua hoi thoai da co).
  if (!existingConv) {
    await attachDefaultTags(prisma, conversationId, hasPhone ? ["tag-1", "tag-2"] : ["tag-1"]);
  }
}

// Qua thoi gian nay thi coi nhu lan dong bo cu da chet (bi dong bang),
// cho phep lan moi chay thay vi doi mai 1 promise khong bao gio xong.
const IN_FLIGHT_STALE_MS = 90 * 1000;

// Chong chay chong cheo RIENG cho tung duong dong bo (06/12 — vu Phuong
// Nhi Nguyen): truoc day poll watermark va Dong bo tay DUNG CHUNG 1 co
// in-flight, nen nut Dong bo tay co the tra ve promise cua poll dang
// chay thay vi tu quet — poll bo sot hoi thoai (do moc watermark) thi
// Dong bo tay cung bo sot theo. Tach rieng de Dong bo tay luon tu lay
// top-60 va hop nhat day du, khong phu thuoc poll.
function makeSingleFlight<T>() {
  let promise: Promise<T> | null = null;
  // Moc bat dau cua lan dong bo dang chay (de phat hien promise ket do
  // serverless dong bang giua chung).
  let startedAt = 0;
  return {
    isInFlight(): boolean {
      if (!promise) return false;
      if (Date.now() - startedAt < IN_FLIGHT_STALE_MS) return true;
      // Promise cu ket qua lau — bo qua de lan moi chay lai.
      promise = null;
      return false;
    },
    current(): Promise<T> | null {
      return promise;
    },
    begin(p: Promise<T>): Promise<T> {
      promise = p;
      startedAt = Date.now();
      return p;
    },
    clear() {
      promise = null;
    },
  };
}
const pollFlight = makeSingleFlight<FastSyncResult>();
const manualFlight = makeSingleFlight<number>();
const manualDetailedFlight = makeSingleFlight<ManualConversationSyncResult>();

// ---------------------------------------------------------------------------
// MOC DONG BO POLL (watermark) — 05/12
// ---------------------------------------------------------------------------
// Poll cu chi lay 5 hoi thoai moi nhat/lan: hoi thoai roi khoi top-5 khi
// co 5 hoi thoai khac moi hon thi khong bao gio duoc keo ve, SDT trong do
// khong di qua hook tu tao don — cung 1 ngay co khach len don, co khach
// khong, chi vi thoi diem gui. Giai phap: moi Trang giu 1 moc thoi gian
// (AppConfig fb_poll_watermark_<pageId>) = updated_time moi nhat da dong
// bo xong; moi lan poll phan trang qua hoi thoai (moi nhat truoc) va hop
// nhat tat ca hoi thoai co updated_time >= moc, dung lai khi gap hoi
// thoai cu hon moc. Moc CHI tien khi quet het toi moc cu (06/12: tien
// moc giua chung khi dung som se lam sot hoi thoai chua xu ly — vu
// Phuong Nhi Nguyen). Dung som thi giu moc cu de lan sau quet lai.
// Lan dau chua co moc: lay tu tin moi nhat da co trong DB (khong quet
// lai lich su).
const POLL_WATERMARK_PREFIX = "fb_poll_watermark_";
const POLL_PAGE_LIMIT = 25;
const POLL_TIME_BUDGET_MS = 40 * 1000;

async function getPollWatermark(prisma: any, pageId: string): Promise<number> {
  const row = await prisma.appConfig.findUnique({
    where: { key: POLL_WATERMARK_PREFIX + pageId },
  });
  if (row?.value) {
    const t = new Date(row.value).getTime();
    if (!Number.isNaN(t) && t > 0) return t;
  }
  const agg = await prisma.conversation.aggregate({
    _max: { lastMessageAt: true },
    where: { channelId: `fb_${pageId}` },
  });
  const max = agg._max?.lastMessageAt ? new Date(agg._max.lastMessageAt).getTime() : 0;
  return Number.isNaN(max) ? 0 : max;
}

async function setPollWatermark(prisma: any, pageId: string, ms: number): Promise<void> {
  const value = new Date(ms).toISOString();
  await prisma.appConfig.upsert({
    where: { key: POLL_WATERMARK_PREFIX + pageId },
    create: { key: POLL_WATERMARK_PREFIX + pageId, value },
    update: { value },
  });
}

const SYNC_LEASE_KEY = "fb_sync_lease_until";
const SYNC_LEASE_TTL_MS = 3 * 60 * 1000;

export interface SyncLease {
  owner: string;
  fence: number;
  value: string;
}

/**
 * Claim lease DB co owner + fencing token: gia tri luu JSON
 * {owner, until, fence}. Chiem lease bang CAS tren gia tri cu chinh
 * xac (updateMany where value = old) nen 2 instance khong cung thang;
 * fence tang moi lan doi chu de luot cu (het han bi chiem) khong ghi
 * de tien trinh/watermark cua luot moi. Loi DB khi claim = fail
 * closed (tra null), khong cho chay tiep nhu truoc. Giai phong chi
 * xoa dung gia tri cua minh, khong xoa lease cua luot khac.
 */
async function claimSyncLease(prisma: any): Promise<SyncLease | null> {
  const owner = `sync-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const until = Date.now() + SYNC_LEASE_TTL_MS;
  try {
    const row = await prisma.appConfig.findUnique({ where: { key: SYNC_LEASE_KEY } });
    if (!row) {
      const value = encodeLeaseValue({ owner, until, fence: 1 });
      try {
        await prisma.appConfig.create({ data: { key: SYNC_LEASE_KEY, value } });
        return { owner, fence: 1, value };
      } catch {
        return null; // luot khac vua tao truoc
      }
    }
    const current = parseLeaseValue(row.value);
    if (leaseIsHeld(current, Date.now())) return null;
    const fence = (current?.fence || 0) + 1;
    const value = encodeLeaseValue({ owner, until, fence });
    const updated = await prisma.appConfig.updateMany({
      where: { key: SYNC_LEASE_KEY, value: row.value },
      data: { value },
    });
    return updated.count > 0 ? { owner, fence, value } : null;
  } catch {
    return null;
  }
}

async function leaseStillHeld(prisma: any, lease: SyncLease | null): Promise<boolean> {
  if (!lease) return false;
  try {
    const row = await prisma.appConfig.findUnique({ where: { key: SYNC_LEASE_KEY } });
    const current = parseLeaseValue(row?.value);
    return Boolean(
      current && current.owner === lease.owner && current.fence === lease.fence &&
      leaseIsHeld(current, Date.now())
    );
  } catch {
    return false;
  }
}

async function releaseSyncLease(prisma: any, lease: SyncLease | null): Promise<void> {
  if (!lease) return;
  await prisma.appConfig.deleteMany({
    where: { key: SYNC_LEASE_KEY, value: lease.value },
  });
}

export interface FastSyncPageResult {
  pageId: string;
  pageName: string;
  watermarkBefore: string | null;
  watermarkAfter: string | null;
  newestSeen: string | null;
  processed: number;
  reachedWatermark: boolean;
  error?: string;
}

export interface FastSyncResult {
  merged: number;
  leaseHeld: boolean;
  startedAt: string;
  finishedAt: string;
  pages: FastSyncPageResult[];
  error?: string;
}

async function setSyncState(prisma: any, key: string, value: string): Promise<void> {
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

/**
 * Dong bo poll theo moc thoi gian (watermark): hop nhat MOI hoi thoai co
 * tin moi ke tu lan poll truoc, khong chi top-5. Tra ve so hoi thoai da
 * xu ly (hop nhat day du hoac bo qua vi da xong). Route doc lai delta tu
 * Prisma sau khi goi. maxPerPage la gioi han an toan so hoi thoai xu ly
 * moi Trang moi lan (mac dinh 200); ngan sach thoi gian 40 giay/lan —
 * het gio thi dung va GIU moc cu de lan sau quet lai tu moc cu
 * (khong tien moc giua chung — tien moc khi chua quet het se lam
 * sot hoi thoai chua xu ly).
 */
export async function fastSyncLatestConversationsDetailed(
  maxPerPage = 200
): Promise<FastSyncResult> {
  maxPerPage = clampLimit(maxPerPage, 200, 200);
  if (pollFlight.isInFlight()) return pollFlight.current()!;
  // Lease co duoc giu boi luot chay nay khong (de finally biet co can
  // giai phong khong). Khai o ngoai IIFE vi finally o ngoai can doc.
  let lease: SyncLease | null = null;
  const promise = (async (): Promise<FastSyncResult> => {
    const startedAt = Date.now();
    const prisma = getPrisma();
    const result: FastSyncResult = {
      merged: 0,
      leaseHeld: false,
      startedAt: new Date(startedAt).toISOString(),
      finishedAt: new Date(startedAt).toISOString(),
      pages: [],
    };
    // Claim lease (xem claimSyncLease): khong claim duoc thi co luot
    // khac dang chay — bo qua ngay, khong dang ky them viec.
    lease = await claimSyncLease(prisma);
    result.leaseHeld = Boolean(lease);
    if (!lease) {
      result.finishedAt = new Date().toISOString();
      return result;
    }
    await setSyncState(prisma, "fb_sync_last_attempt_at", result.startedAt).catch(() => {});
    const config = await getFbWebhookConfig();
    const allPages = (config.connectedPages || []).filter(
      (p) => p.isActive && p.pageAccessToken && p.pageId
    );
    const pagesToSync =
      allPages.length > 0
        ? allPages
        : config.pageAccessToken && config.pageId
          ? [
              {
                pageId: config.pageId,
                pageName: config.pageName || "Fanpage Facebook",
                pageAccessToken: config.pageAccessToken,
                pageAvatar: config.pageAvatar || "",
                isActive: true,
              },
            ]
          : [];
    if (pagesToSync.length === 0) {
      result.error = "no-connected-page";
      result.finishedAt = new Date().toISOString();
      await setSyncState(prisma, "fb_sync_last_error", result.error).catch(() => {});
      return result;
    }

    let merged = 0;
    try {
      for (const page of pagesToSync) {
        const pageResult: FastSyncPageResult = {
          pageId: page.pageId,
          pageName: page.pageName,
          watermarkBefore: null,
          watermarkAfter: null,
          newestSeen: null,
          processed: 0,
          reachedWatermark: false,
        };
        result.pages.push(pageResult);
        if (Date.now() - startedAt > POLL_TIME_BUDGET_MS - 5000) {
          pageResult.error = "time-budget-before-page";
          continue;
        }
        const watermark = await getPollWatermark(prisma, page.pageId);
        pageResult.watermarkBefore = watermark ? new Date(watermark).toISOString() : null;
        pageResult.watermarkAfter = pageResult.watermarkBefore;
        let after: string | null = null;
        let newestSeen: number | null = null;
        let reachedWatermark = false;
        let processedThisPage = 0;

        while (processedThisPage < maxPerPage) {
          if (Date.now() - startedAt > POLL_TIME_BUDGET_MS - 3000) break;
          let pageRes: { conversations: any[]; nextAfter: string | null };
          try {
            pageRes = await metaClient.getConversationsPage(
              page.pageId,
              page.pageAccessToken,
              POLL_PAGE_LIMIT,
              after
            );
          } catch (e: any) {
            pageResult.error = String(e?.message || e || "graph-error").slice(0, 300);
            console.error("[poll-watermark] loi lay trang hoi thoai:", page.pageId, e);
            break;
          }
          const { conversations, nextAfter } = pageRes;
          if (conversations.length === 0) {
            reachedWatermark = true;
            break;
          }
          const alreadyMerged = await getAlreadyMergedRawConversations(
            prisma,
            page,
            conversations
          );
          let stoppedMidPage = false;
          for (const raw of conversations) {
            if (Date.now() - startedAt > POLL_TIME_BUDGET_MS - 3000) {
              stoppedMidPage = true;
              break;
            }
            const updatedMs = raw.updated_time ? new Date(raw.updated_time).getTime() : 0;
            // Dung khi gap hoi thoai cu hon moc (cac hoi thoai sau con cu hon).
            // Dung < (khong phai <=) de khong bo sot 2 hoi thoai cung
            // updated_time den mili-giay.
            if (updatedMs && updatedMs < watermark) {
              reachedWatermark = true;
              break;
            }
            if (newestSeen === null && updatedMs) newestSeen = updatedMs;
            // Bo qua nhanh hoi thoai da hop nhat day du (khong lap lai).
            if (alreadyMerged.has(raw)) {
              merged++;
              processedThisPage++;
              continue;
            }
            await mergeRawConversation(prisma, page, raw);
            merged++;
            processedThisPage++;
          }
          // KHONG luu moc tien trien giua lan (06/12 — vu Phuong Nhi
          // Nguyen): luu moc = hoi thoai xu ly cuoi cung se lam moc vuot
          // qua cac hoi thoai chua xu ly trong trang do/trang sau; lan
          // sau dung ngay o hoi thoai dau tien cu hon moc va khong bao
          // gio hop nhat chung. Giu moc cu de lan sau quet lai tu moc
          // cu; hoi thoai da xong duoc bo qua nhanh (re, 1-2 query).
          if (reachedWatermark || stoppedMidPage) break;
          if (!nextAfter) {
            reachedWatermark = true;
            break;
          }
          after = nextAfter;
        }

        pageResult.processed = processedThisPage;
        pageResult.reachedWatermark = reachedWatermark;
        pageResult.newestSeen = newestSeen ? new Date(newestSeen).toISOString() : null;
        // Chi tien moc khi quet het toi moc cu (reachedWatermark): moi
        // hoi thoai moi hon moc cu deu da duoc xu ly nen tien len
        // newestSeen la an toan. Dung giua chung (het gio, gioi han,
        // loi lay trang) thi GIU NGUYEN moc cu — lan sau quet lai tu
        // moc cu va se gap lai hoi thoai chua xu ly.
        if (reachedWatermark && newestSeen !== null) {
          // Fencing: lease da bi luot khac chiem thi khong tien moc.
          if (!(await leaseStillHeld(prisma, lease))) {
            pageResult.error = "lease-lost";
            continue;
          }
          await setPollWatermark(prisma, page.pageId, newestSeen);
          pageResult.watermarkAfter = new Date(newestSeen).toISOString();
        } else if (!reachedWatermark) {
          console.warn(
            "[poll-watermark] dung giua chung chua toi moc cu, giu moc cu:",
            page.pageId,
            "moc cu:",
            new Date(watermark).toISOString(),
            "da xu ly:",
            processedThisPage
          );
        }
      }
      await prisma.appConfig.upsert({
        where: { key: "fb_last_synced_at" },
        create: { key: "fb_last_synced_at", value: new Date().toISOString() },
        update: { value: new Date().toISOString() },
      });
      const allReached =
        result.pages.length > 0 && result.pages.every((x) => x.reachedWatermark && !x.error);
      if (allReached) {
        await setSyncState(prisma, "fb_sync_last_success_at", new Date().toISOString());
        await setSyncState(prisma, "fb_sync_last_error", "");
      } else {
        const stale = result.pages
          .filter((x) => !x.reachedWatermark || x.error)
          .map((x) => `${x.pageId}:${x.error || "watermark-not-reached"}`)
          .join(",");
        await setSyncState(prisma, "fb_sync_last_error", stale || "watermark-not-reached");
        console.error("[sync-health] STALE watermark chua bat kip:", stale);
      }
    } catch (err: any) {
      result.error = String(err?.message || err || "sync-error").slice(0, 300);
      await setSyncState(prisma, "fb_sync_last_error", result.error).catch(() => {});
      console.error("Lỗi fastSyncLatestConversations:", err);
    }
    result.merged = merged;
    result.finishedAt = new Date().toISOString();
    return result;
  })().finally(async () => {
    pollFlight.clear();
    if (!lease) return;
    const prisma = getPrisma();
    // Giai phong lease + cap nhat moc KE CA khi chay loi/do giua chung:
    // truoc day loi se bo qua cap nhat moc nen moi poll 5s sau lai dang
    // ky them 1 fastSync (stampede). Watermark rieng van giu moc cu khi
    // dung som nen khong sot tin (fix 06/12).
    await releaseSyncLease(prisma, lease).catch(() => {});
    await prisma.appConfig
      .upsert({
        where: { key: "fb_last_synced_at" },
        create: { key: "fb_last_synced_at", value: new Date().toISOString() },
        update: { value: new Date().toISOString() },
      })
      .catch(() => {});
  });
  return pollFlight.begin(promise);
}

export async function fastSyncLatestConversations(maxPerPage = 200): Promise<number> {
  const result = await fastSyncLatestConversationsDetailed(maxPerPage);
  return result.merged;
}

export interface ManualConversationSyncResult {
  scanned: number;
  merged: number;
  skippedUnchanged: number;
  failed: number;
  incomplete: boolean;
  errors: string[];
  startedAt: string;
  finishedAt: string;
}

const MANUAL_SYNC_TIME_BUDGET_MS = 150 * 1000;
const MANUAL_SYNC_CONCURRENCY = 4;

/**
 * Dong bo tay hoi thoai (nut "Dong bo"): quet toi da
 * maxConversationsPerSource hoi thoai moi nhat moi Trang, BO QUA nhanh
 * hoi thoai khong doi (da hop nhat day du) va chi merge hoi thoai co
 * tin moi/thieu, chay song song co gioi han. Truoc day merge tuan tu
 * toan bo 60 hoi thoai x 25 tin ke ca khong doi, cong binh luan + SPX
 * vuot 300 giay Vercel -> timeout giua chung, hoi thoai o cuoi danh
 * sach (chieu/toi) khong bao gio ve app ma giao dien van bao thanh
 * cong (10/12). Nay co ngan sach thoi gian, loi tung hoi thoai khong
 * chan cac hoi thoai khac, va ket qua chi tiet de route/giao dien bao
 * ro neu chua du thay vi am tham thieu.
 */
export async function syncConversationsFromMetaDetailed(
  maxConversationsPerSource = 100
): Promise<ManualConversationSyncResult> {
  if (manualDetailedFlight.isInFlight()) return manualDetailedFlight.current()!;
  const promise = syncConversationsFromMetaDetailedInner(maxConversationsPerSource).finally(() => {
    manualDetailedFlight.clear();
  });
  return manualDetailedFlight.begin(promise);
}

async function syncConversationsFromMetaDetailedInner(
  maxConversationsPerSource = 100
): Promise<ManualConversationSyncResult> {
  maxConversationsPerSource = clampLimit(maxConversationsPerSource, 100, 100);
  const startedAtMs = Date.now();
  const result: ManualConversationSyncResult = {
    scanned: 0,
    merged: 0,
    skippedUnchanged: 0,
    failed: 0,
    incomplete: false,
    errors: [],
    startedAt: new Date(startedAtMs).toISOString(),
    finishedAt: new Date(startedAtMs).toISOString(),
  };
  const prisma = getPrisma();
  const config = await getFbWebhookConfig();
  const allPages = (config.connectedPages || []).filter(
    (p) => p.isActive && p.pageAccessToken && p.pageId
  );
  const pagesToSync =
    allPages.length > 0
      ? allPages
      : config.pageAccessToken && config.pageId
        ? [
            {
              pageId: config.pageId,
              pageName: config.pageName || "Fanpage Facebook",
              pageAccessToken: config.pageAccessToken,
              pageAvatar: config.pageAvatar || "",
              isActive: true,
            },
          ]
        : [];
  if (pagesToSync.length === 0) {
    result.incomplete = true;
    result.errors.push("no-connected-page");
    result.finishedAt = new Date().toISOString();
    return result;
  }

  for (const page of pagesToSync) {
    let after: string | null = null;
    let scannedThisPage = 0;
    while (scannedThisPage < maxConversationsPerSource) {
      if (Date.now() - startedAtMs > MANUAL_SYNC_TIME_BUDGET_MS) {
        result.incomplete = true;
        result.errors.push("time-budget");
        break;
      }
      let pageRes: { conversations: any[]; nextAfter: string | null };
      try {
        pageRes = await metaClient.getConversationsPage(
          page.pageId,
          page.pageAccessToken,
          Math.min(25, maxConversationsPerSource - scannedThisPage),
          after
        );
      } catch (e: any) {
        result.failed++;
        result.incomplete = true;
        result.errors.push(String(e?.message || e || "graph-error").slice(0, 200));
        break;
      }
      const { conversations, nextAfter } = pageRes;
      if (conversations.length === 0) break;
      scannedThisPage += conversations.length;
      result.scanned += conversations.length;
      const alreadyMerged = await getAlreadyMergedRawConversations(prisma, page, conversations);
      const changed = conversations.filter((raw) => !alreadyMerged.has(raw));
      result.skippedUnchanged += conversations.length - changed.length;
      // Merge song song co gioi han: pool Neon 5 ket noi, 4 luong la
      // du nhanh ma khong doi het ket noi cua cac truy van khac.
      let cursor = 0;
      const workers = Array.from(
        { length: Math.min(MANUAL_SYNC_CONCURRENCY, changed.length) },
        async () => {
          while (cursor < changed.length) {
            if (Date.now() - startedAtMs > MANUAL_SYNC_TIME_BUDGET_MS) {
              result.incomplete = true;
              return;
            }
            const raw = changed[cursor++];
            try {
              await mergeRawConversation(prisma, page, raw);
              result.merged++;
            } catch (e: any) {
              result.failed++;
              result.incomplete = true;
              result.errors.push(String(e?.message || e || "merge-error").slice(0, 200));
              console.error("[manual-sync] merge hoi thoai loi:", e);
            }
          }
        }
      );
      await Promise.all(workers);
      if (result.incomplete && result.errors.includes("time-budget")) break;
      if (!nextAfter) break;
      after = nextAfter;
    }
  }

  result.finishedAt = new Date().toISOString();
  // Moc + bao cao luot dong bo tay gan nhat: kiem chung duoc so luong
  // da quet/merge/bo qua/loi thay vi chi biet "thanh cong".
  await prisma.appConfig.upsert({
    where: { key: "fb_last_synced_at" },
    create: { key: "fb_last_synced_at", value: result.finishedAt },
    update: { value: result.finishedAt },
  }).catch(() => {});
  await setSyncState(prisma, "fb_manual_sync_last_report", JSON.stringify(result)).catch(() => {});
  await setSyncState(
    prisma,
    "fb_sync_last_error",
    result.incomplete ? result.errors.join(",").slice(0, 300) || "incomplete" : ""
  ).catch(() => {});
  if (!result.incomplete) {
    await setSyncState(prisma, "fb_sync_last_success_at", result.finishedAt).catch(() => {});
  }
  return result;
}

export async function syncConversationsFromMeta(
  maxConversationsPerSource = 100
): Promise<number> {
  if (manualFlight.isInFlight()) return manualFlight.current()!;
  const promise = (async () => {
    const detailed = await syncConversationsFromMetaDetailed(maxConversationsPerSource);
    return detailed.scanned;
  })().finally(() => {
    manualFlight.clear();
  });
  return manualFlight.begin(promise);
}


// ---------------------------------------------------------------------------
// DONG BO TAY CHIA LO TIEP NOI DUOC (10/12 toi)
// ---------------------------------------------------------------------------
// Van de: 1 request Dong bo chay ca 100 hoi thoai + binh luan + SPX,
// Vercel cat o 300 giay thi mat toan bo tien trinh, bam lai lai lam tu
// dau va lai bi cat dung cho do. Nay moi request chi lam 1 lo ngan
// (ngan sach 40 giay, 1 trang Graph 25 hoi thoai), tien trinh (Trang
// dang quet, cursor Graph, so da quet/cap nhat/bo qua/loi) luu ben
// vung trong AppConfig sau TUNG hoi thoai merge xong. Giao dien tu
// goi lo tiep theo trong cung 1 lan bam Dong bo; neu request chet
// giua chung thi lan bam sau tiep tuc dung trang Graph chua xong,
// hoi thoai da merge duoc bo qua nhanh (getAlreadyMergedRawConversations)
// thay vi lam lai tu dau.
export interface ManualSyncChunkResult {
  done: boolean;
  busy?: boolean;
  scanned: number;
  merged: number;
  skippedUnchanged: number;
  failed: number;
  remainingInPage: number;
  incomplete: boolean;
  errors: string[];
  startedAt: string;
  finishedAt: string;
}

interface ManualSyncProgress {
  runId: string;
  startedAt: string;
  updatedAt: string;
  pageIdx: number;
  // Cursor `after` chi co nghia voi dung Trang nay; danh sach Trang
  // doi thu tu giua cac lo thi phai doi chieu pageId, khong dung index.
  pageId?: string | null;
  after: string | null;
  scannedThisPage: number;
  pageScannedCounted: boolean;
  pageSkippedCounted: boolean;
  scanned: number;
  merged: number;
  skippedUnchanged: number;
  failed: number;
  failedIds: string[];
  errors: string[];
  done: boolean;
}

const MANUAL_SYNC_PROGRESS_KEY = "fb_manual_sync_progress";
const MANUAL_SYNC_CHUNK_BUDGET_MS = 40 * 1000;
const MANUAL_SYNC_MAX_PER_PAGE = 100;

async function loadManualSyncProgress(prisma: any): Promise<ManualSyncProgress | null> {
  try {
    const row = await prisma.appConfig.findUnique({ where: { key: MANUAL_SYNC_PROGRESS_KEY } });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== "object" || !parsed.runId) return null;
    return parsed as ManualSyncProgress;
  } catch {
    return null;
  }
}

async function saveManualSyncProgress(
  prisma: any,
  progress: ManualSyncProgress,
  lease?: SyncLease | null
): Promise<void> {
  // Fencing: luot da mat lease khong duoc ghi de tien trinh cua luot moi.
  if (lease && !(await leaseStillHeld(prisma, lease))) {
    throw new Error("sync-lease-lost");
  }
  progress.updatedAt = new Date().toISOString();
  await setSyncState(prisma, MANUAL_SYNC_PROGRESS_KEY, JSON.stringify(progress));
}

function newManualSyncProgress(): ManualSyncProgress {
  const now = new Date().toISOString();
  return {
    runId: `manual-${Date.now()}`,
    startedAt: now,
    updatedAt: now,
    pageIdx: 0,
    pageId: null,
    after: null,
    scannedThisPage: 0,
    pageScannedCounted: false,
    pageSkippedCounted: false,
    scanned: 0,
    merged: 0,
    skippedUnchanged: 0,
    failed: 0,
    failedIds: [],
    errors: [],
    done: false,
  };
}


// Backfill ten that cho khach dang placeholder. Nguon theo thu tu:
// ten nguoi gui da luu tren tin cu, ten tren don, profile PSID, roi
// hoi thoai Graph theo PSID (participants/from). Chi sua ten/avatar/
// link tim kiem; khong cham noi dung tin hay don.
export async function repairPlaceholderCustomerNames(
  prisma: any,
  pages: Array<{ pageId: string; pageAccessToken?: string }>,
  limit = 60
): Promise<{ scanned: number; repaired: number }> {
  // Quet thang theo dang placeholder: lay 500 khach moi nhat roi loc
  // se sot placeholder cu khi nhieu khach vua cap nhat (22/12 con
  // "Khach Facebook (0304)" sau khi anh bam Dong bo).
  const candidates = await prisma.customer.findMany({
    where: {
      fbUserPsid: { not: null },
      OR: [
        { name: { startsWith: "Khách Facebook" } },
        { name: { startsWith: "Khách Hàng Facebook" } },
        { name: { startsWith: "Khach Facebook" } },
        { name: { startsWith: "Khach Hang Facebook" } },
        { name: "Người dùng Facebook" },
        { name: "Nguoi dung Facebook" },
        { name: "Facebook User" },
        { name: "Khách Hàng" },
        { name: "Khách" },
      ],
    },
    select: { id: true, name: true, fbUserPsid: true, avatar: true },
    orderBy: { updatedAt: "desc" },
    take: Math.max(limit, 60),
  });
  const placeholders = candidates
    .filter((c: any) => isPlaceholderCustomerName(c.name))
    .slice(0, limit);
  let repaired = 0;
  for (const customer of placeholders) {
    let name: string | null = null;
    let avatar: string | null = null;
    const convs = await prisma.conversation.findMany({
      where: { customerId: customer.id },
      select: { id: true },
      take: 5,
    });
    if (convs.length > 0) {
      const msgs = await prisma.message.findMany({
        where: {
          conversationId: { in: convs.map((c: any) => c.id) },
          senderType: "CUSTOMER",
        },
        select: { senderName: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      name = realCustomerName(...msgs.map((m: any) => m.senderName));
    }
    if (!name) {
      const orders = await prisma.order.findMany({
        where: { customerId: customer.id },
        select: { customerName: true },
        orderBy: { createdAt: "desc" },
        take: 5,
      }).catch(() => []);
      name = realCustomerName(...orders.map((o: any) => o.customerName));
    }
    if (!name && customer.fbUserPsid) {
      for (const page of pages) {
        if (!page.pageAccessToken) continue;
        try {
          const profile = await metaClient.getUserProfile(customer.fbUserPsid, page.pageAccessToken);
          name = profileDisplayName(profile);
          if (name) avatar = profile.profile_pic || null;
        } catch {}
        if (!name) {
          name = await resolveCustomerNameViaConversation(
            page.pageId,
            page.pageAccessToken,
            customer.fbUserPsid
          );
        }
        if (name) break;
      }
    }
    if (name) {
      await prisma.customer.update({
        where: { id: customer.id },
        data: {
          name,
          avatar: avatar || (!customer.avatar || customer.avatar.includes("ui-avatars.com") ? uiAvatar(name) : customer.avatar),
          fbProfileUrl: `https://www.facebook.com/search/people/?q=${encodeURIComponent(name)}`,
        },
      });
      // Ten nguoi gui tren tin cu cung dang placeholder thi sua theo,
      // khong de timeline con "Khach Facebook (1234)".
      const convs2 = await prisma.conversation.findMany({
        where: { customerId: customer.id },
        select: { id: true },
        take: 5,
      }).catch(() => []);
      if (convs2.length > 0) {
        await prisma.message.updateMany({
          where: {
            conversationId: { in: convs2.map((c: any) => c.id) },
            senderType: "CUSTOMER",
            senderName: customer.name,
          },
          data: { senderName: name },
        }).catch(() => null);
      }
      repaired++;
    }
  }
  return { scanned: placeholders.length, repaired };
}

export async function syncManualConversationsChunk(
  reset = false
): Promise<ManualSyncChunkResult> {
  const chunkStartedAt = Date.now();
  const prisma = getPrisma();
  let progress = reset ? null : await loadManualSyncProgress(prisma);
  // Tien trinh cu da xong hoac qua cu (>30 phut, coi nhu bo) thi bat
  // dau luot moi; tien trinh dang do thi TIEP TUC, khong lam lai.
  if (
    !progress ||
    progress.done ||
    Date.now() - new Date(progress.updatedAt).getTime() > 30 * 60 * 1000
  ) {
    progress = newManualSyncProgress();
  }
  const toResult = (done: boolean, remainingInPage: number, busy = false): ManualSyncChunkResult => ({
    done,
    busy,
    scanned: progress!.scanned,
    merged: progress!.merged,
    skippedUnchanged: progress!.skippedUnchanged,
    failed: progress!.failed,
    remainingInPage,
    incomplete: !done || progress!.failed > 0,
    errors: progress!.errors.slice(-5),
    startedAt: progress!.startedAt,
    finishedAt: new Date().toISOString(),
  });

  // Lease DB: chi 1 lo chay tai 1 thoi diem tren moi instance. Lo
  // khac dang chay thi bao busy de giao dien cho roi goi tiep, khong
  // chay chong len nhau (pool Neon chi 5 ket noi).
  const lease = await claimSyncLease(prisma);
  if (!lease) return toResult(false, -1, true);
  try {
    const config = await getFbWebhookConfig();
    const allPages = (config.connectedPages || []).filter(
      (p) => p.isActive && p.pageAccessToken && p.pageId
    );
    const pagesToSync =
      allPages.length > 0
        ? allPages
        : config.pageAccessToken && config.pageId
          ? [
              {
                pageId: config.pageId,
                pageName: config.pageName || "Fanpage Facebook",
                pageAccessToken: config.pageAccessToken,
                pageAvatar: config.pageAvatar || "",
                isActive: true,
              },
            ]
          : [];
    if (pagesToSync.length > 0) {
      const resolved = resolveProgressPage(progress, pagesToSync.map((x) => x.pageId));
      if (resolved.action === "reset") {
        progress = newManualSyncProgress();
      } else {
        progress.pageIdx = resolved.pageIdx;
      }
      progress.pageId = pagesToSync[progress.pageIdx]?.pageId || null;
    }
    if (pagesToSync.length === 0) {
      progress.done = true;
      progress.failed++;
      progress.errors.push("no-connected-page");
      await saveManualSyncProgress(prisma, progress, lease);
      return toResult(true, 0);
    }

    // Moi lan Dong bo sua toi da 60 ten placeholder; loi backfill
    // khong duoc chan dong bo tin.
    await repairPlaceholderCustomerNames(prisma, pagesToSync).catch(() => null);

    while (progress.pageIdx < pagesToSync.length) {
      const page = pagesToSync[progress.pageIdx];
      if (progress.scannedThisPage >= MANUAL_SYNC_MAX_PER_PAGE) {
        progress.pageIdx++;
        progress.pageId = pagesToSync[progress.pageIdx]?.pageId || null;
        progress.after = null;
        progress.scannedThisPage = 0;
        progress.pageScannedCounted = false;
        progress.pageSkippedCounted = false;
        await saveManualSyncProgress(prisma, progress, lease);
        continue;
      }
      let pageRes: { conversations: any[]; nextAfter: string | null };
      try {
        pageRes = await metaClient.getConversationsPage(
          page.pageId,
          page.pageAccessToken,
          Math.min(25, MANUAL_SYNC_MAX_PER_PAGE - progress.scannedThisPage),
          progress.after
        );
      } catch (e: any) {
        // Loi lay trang Graph: giu nguyen cursor de lan sau thu lai
        // dung trang nay, bao chua xong thay vi bo qua Trang.
        progress.failed++;
        progress.errors.push(String(e?.message || e || "graph-error").slice(0, 200));
        await saveManualSyncProgress(prisma, progress, lease);
        return toResult(false, -1);
      }
      const { conversations, nextAfter } = pageRes;
      if (!progress.pageScannedCounted) {
        progress.scanned += conversations.length;
        progress.pageScannedCounted = true;
      }
      if (conversations.length === 0) {
        progress.pageIdx++;
        progress.pageId = pagesToSync[progress.pageIdx]?.pageId || null;
        progress.after = null;
        progress.scannedThisPage = 0;
        progress.pageScannedCounted = false;
        progress.pageSkippedCounted = false;
        await saveManualSyncProgress(prisma, progress, lease);
        continue;
      }
      const alreadyMerged = await getAlreadyMergedRawConversations(prisma, page, conversations);
      const changed = conversations.filter((raw) => {
        if (alreadyMerged.has(raw)) return false;
        const participants = raw.participants?.data || [];
        const customerPart = participants.find((p: any) => p.id !== page.pageId) || participants[0];
        const psid = customerPart ? customerPart.id : raw.id;
        // Hoi thoai da loi trong luot nay khong thu lai vo han; lan
        // bam Dong bo sau (luot moi) se thu lai.
        return !progress!.failedIds.includes(`${page.pageId}:${psid}`);
      });
      if (!progress.pageSkippedCounted) {
        progress.skippedUnchanged += conversations.length - changed.length;
        progress.pageSkippedCounted = true;
      }
      // Merge TUAN TU tung hoi thoai: song song 4 luong tung lam
      // pool Neon can ket noi va ca 20 hoi thoai cung loi ngay truy
      // van dau tien (10/12 20:51). Tuan tu + ngan sach lo 40 giay
      // thi moi lo van tien duoc it nhat vai hoi thoai.
      let remaining = changed.length;
      for (const raw of changed) {
        if (Date.now() - chunkStartedAt > MANUAL_SYNC_CHUNK_BUDGET_MS) {
          await saveManualSyncProgress(prisma, progress, lease);
          return toResult(false, remaining);
        }
        const participants = raw.participants?.data || [];
        const customerPart = participants.find((p: any) => p.id !== page.pageId) || participants[0];
        const psid = customerPart ? customerPart.id : raw.id;
        try {
          await mergeRawConversation(prisma, page, raw);
          progress.merged++;
        } catch (e: any) {
          progress.failed++;
          progress.failedIds.push(`${page.pageId}:${psid}`);
          progress.errors.push(String(e?.message || e || "merge-error").slice(0, 200));
          console.error("[manual-sync-chunk] merge hoi thoai loi:", e);
        }
        remaining--;
        // Luu tien trinh sau TUNG hoi thoai: request chet giua chung
        // cung khong mat so lieu, lan sau tiep tuc dung trang nay.
        await saveManualSyncProgress(prisma, progress, lease);
      }
      // Trang Graph nay xong: tien cursor.
      progress.scannedThisPage += conversations.length;
      progress.after = nextAfter;
      progress.pageScannedCounted = false;
      progress.pageSkippedCounted = false;
      if (!nextAfter || progress.scannedThisPage >= MANUAL_SYNC_MAX_PER_PAGE) {
        progress.pageIdx++;
        progress.pageId = pagesToSync[progress.pageIdx]?.pageId || null;
        progress.after = null;
        progress.scannedThisPage = 0;
      }
      await saveManualSyncProgress(prisma, progress, lease);
      // Het ngan sach lo sau 1 trang Graph: tra ve de giao dien goi
      // lo tiep theo bang request moi, khong keo dai request nay.
      if (Date.now() - chunkStartedAt > MANUAL_SYNC_CHUNK_BUDGET_MS / 2) {
        const done = progress.pageIdx >= pagesToSync.length;
        if (done) progress.done = true;
        await saveManualSyncProgress(prisma, progress, lease);
        return toResult(done, 0);
      }
    }

    progress.done = true;
    await saveManualSyncProgress(prisma, progress, lease);
    const result = toResult(true, 0);
    await prisma.appConfig.upsert({
      where: { key: "fb_last_synced_at" },
      create: { key: "fb_last_synced_at", value: result.finishedAt },
      update: { value: result.finishedAt },
    }).catch(() => {});
    await setSyncState(prisma, "fb_manual_sync_last_report", JSON.stringify(result)).catch(() => {});
    await setSyncState(
      prisma,
      "fb_sync_last_error",
      result.incomplete ? result.errors.join(",").slice(0, 300) || "incomplete" : ""
    ).catch(() => {});
    if (!result.incomplete) {
      await setSyncState(prisma, "fb_sync_last_success_at", result.finishedAt).catch(() => {});
    }
    return result;
  } finally {
    await releaseSyncLease(prisma, lease).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// BACKFILL HOI THOAI 5 NGAY (05/12, theo yeu cau cua anh)
// ---------------------------------------------------------------------------
// Poll chi dong bo 5 hoi thoai moi nhat/lan nen hoi thoai roi khoi top-5
// khong bao gio duoc keo ve — tin nhan SDT trong do khong di qua hook tu
// tao don, va luoi quet lai (chi quet DB) cung khong thay. Backfill nay
// phan trang qua toan bo hoi thoai cua Trang (moi nhat truoc), dung lai khi
// gap hoi thoai cu hon 5 ngay, va hop nhat bang mergeRawConversation giong
// het poll (ke ca hook tu tao don — hook tu chan tin cu hon 48 gio nen
// backfill khong sinh don tu tin lich su cu).
//
// Moi lan goi chi xu ly 1 trang/Trang (25 hoi thoai) trong ngan sach thoi
// gian ~40 giay (gioi han serverless Vercel), tra ve cursor de lan goi sau
// tiep tuc. Cursor la JSON { pageId: after } ma hoa base64url (mo, chi luu
// vi tri phan trang, khong chua bi mat).

export interface BackfillConversationsResult {
  done: boolean;
  incomplete: boolean;
  error?: string;
  nextCursor: string | null;
  processedConversations: number;
  skippedConversations: number;
  scannedMessages: number;
  createdOrders: number;
  debug?: {
    cutoffISO: string;
    pages: { pageId: string; fetched: number; stopReason: string; sampleUpdated: (string | null)[]; stoppedAtUpdated?: string | null }[];
  };
}

const BACKFILL_DAYS = 5;
const BACKFILL_PAGE_LIMIT = 25;
const BACKFILL_TIME_BUDGET_MS = 40 * 1000;

// Cursor: JSON { pageId: after | "START" } ma hoa base64url. "START" nghia
// la Trang chua xong va lan sau bat dau tu dau trang (after=null). PHAI
// dung sentinel chu khong dung null — null bi loc mat khi ma hoa nen
// "chua xong" se bien thanh "da xong" (loi gap 05/12: dung giua trang 1
// vi het thoi gian nhung van tra done=true).
const BACKFILL_CURSOR_START = "START";

function encodeBackfillCursor(cursors: Record<string, string>): string | null {
  const entries = Object.entries(cursors);
  if (entries.length === 0) return null;
  return Buffer.from(JSON.stringify(Object.fromEntries(entries))).toString("base64url");
}

function decodeBackfillCursor(cursor: string | null | undefined): Record<string, string | null> {
  if (!cursor) return {};
  try {
    const obj = JSON.parse(Buffer.from(cursor, "base64url").toString("utf-8"));
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      const out: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (typeof k !== "string") continue;
        if (v === BACKFILL_CURSOR_START || v === null) out[k] = null;
        else if (typeof v === "string" && v) out[k] = v;
      }
      return out;
    }
  } catch {
    // Cursor hong -> bat dau lai tu dau (an toan: merge la upsert, hook chan trung).
  }
  return {};
}

// Kiem tra nhanh hoi thoai da hop nhat day du chua (1-2 truy van re thay
// vi ~30 truy van cua merge day du). Dung de bo qua cac hoi thoai da xong
// khi lay lai cung trang (do dung giua trang vi het thoi gian) — neu
// khong, moi lan goi lai hop nhat tu dau va khong bao gio tien duoc
// (livelock: so hoi thoai phai hop nhat lai tang dan moi lan goi). An toan:
// chi bo qua khi lastMessageAt khop raw.updated_time (khong co tin moi —
// merge dat lastMessageAt = new Date(raw.updated_time)) VA so tin trong
// DB >= so tin trong raw (merge truoc khong bi ngat giua chung). Neu
// khong khop thi merge day du binh thuong (khong mat tin).
async function getAlreadyMergedRawConversations(
  prisma: any,
  page: { pageId: string },
  rawConversations: any[]
): Promise<Set<any>> {
  const merged = new Set<any>();
  try {
    const candidates = rawConversations.map((raw) => {
      const participants = raw.participants?.data || [];
      const customerPart = participants.find((p: any) => p.id !== page.pageId) || participants[0];
      const customerPsid = customerPart ? customerPart.id : raw.id;
      const identity = pageConversationIdentity(page.pageId, customerPsid);
      return {
        raw,
        identity,
        convIds: [identity.pageConvId, identity.legacyConvId],
        rawTime: raw.updated_time ? new Date(raw.updated_time).getTime() : 0,
        rawMessageIds: (raw.messages?.data || []).map((m: any) => m.id).filter(Boolean),
      };
    });
    const convIds = [...new Set(candidates.flatMap((c) => c.convIds))];
    const allRawIds = [...new Set(candidates.flatMap((c) => c.rawMessageIds))];
    if (convIds.length === 0) return merged;
    const placeholderCustomerIds = new Set(
      (
        await prisma.customer.findMany({
          where: { id: { in: [...new Set(candidates.map((c) => c.identity.customerId))] } },
          select: { id: true, name: true },
        })
      )
        .filter((c: any) => isPlaceholderCustomerName(c.name))
        .map((c: any) => c.id)
    );
    const [convRows, messageRows] = await Promise.all([
      prisma.conversation.findMany({
        where: { id: { in: convIds } },
        select: { id: true, channelId: true, customerId: true, lastMessageAt: true },
      }),
      // Kiem tra thieu theo tung message ID trong dung hoi thoai,
      // khong dem tong so tin (tong bang nhau van co the thieu ID,
      // vd tin he thong SPX lam phinh so dem).
      allRawIds.length
        ? prisma.message.findMany({
            where: { id: { in: allRawIds } },
            select: { id: true, conversationId: true },
          })
        : Promise.resolve([]),
    ]);
    for (const candidate of candidates) {
      const conv = pickPageConversation(convRows, candidate.identity);
      if (!conv) continue;
      const dbTime = conv.lastMessageAt ? new Date(conv.lastMessageAt).getTime() : 0;
      const done = isRawConversationMerged({
        rawTime: candidate.rawTime,
        dbTime,
        rawMessageIds: candidate.rawMessageIds,
        existingRows: messageRows,
        allowedConversationIds: candidate.convIds,
      });
      if (done && !placeholderCustomerIds.has(candidate.identity.customerId)) merged.add(candidate.raw);
    }
  } catch {
    // Loi kiem tra nhanh thi merge day du nhu cu, khong bo sot.
    return new Set();
  }
  return merged;
}

export async function backfillConversationsPage(
  cursor?: string | null
): Promise<BackfillConversationsResult> {
  const startedAt = Date.now();
  const cutoff = new Date(Date.now() - BACKFILL_DAYS * 24 * 60 * 60 * 1000);
  const prisma = getPrisma();
  const config = await getFbWebhookConfig();
  const allPages = (config.connectedPages || []).filter(
    (p) => p.isActive && p.pageAccessToken && p.pageId
  );
  const pagesToSync =
    allPages.length > 0
      ? allPages
      : config.pageAccessToken && config.pageId
        ? [
            {
              pageId: config.pageId,
              pageName: config.pageName || "Fanpage Facebook",
              pageAccessToken: config.pageAccessToken,
              pageAvatar: config.pageAvatar || "",
              isActive: true,
            },
          ]
        : [];

  const result: BackfillConversationsResult = {
    done: true,
    incomplete: false,
    nextCursor: null,
    processedConversations: 0,
    skippedConversations: 0,
    scannedMessages: 0,
    createdOrders: 0,
    debug: { cutoffISO: cutoff.toISOString(), pages: [] },
  };

  if (pagesToSync.length === 0) {
    return { ...result, done: false, incomplete: true, error: "no-connected-page" };
  }

  const cursors = decodeBackfillCursor(cursor);
  // Chi giu Trang chua xong; Trang xong se khong co trong map nay.
  // Gia tri la after-cursor, hoac "START" neu Trang chua xong va lan sau
  // bat dau tu dau trang (after=null).
  const remaining: Record<string, string> = {};

  for (const page of pagesToSync) {
    const after: string | null = cursors[page.pageId] ?? null;

    // Het ngan sach truoc khi toi Trang nay -> giu nguyen cursor de lan sau.
    if (Date.now() - startedAt > BACKFILL_TIME_BUDGET_MS - 5000) {
      remaining[page.pageId] = after ?? BACKFILL_CURSOR_START;
      continue;
    }

    let finished = false;
    let stopReason = "ok";
    let stoppedAtUpdated: string | null = null;

    try {
      const { conversations, nextAfter } = await metaClient.getConversationsPage(
        page.pageId,
        page.pageAccessToken,
        BACKFILL_PAGE_LIMIT,
        after
      );

      const sampleUpdated = conversations.slice(0, 5).map((r: any) => r.updated_time ?? null);
      result.debug!.pages.push({ pageId: page.pageId, fetched: conversations.length, stopReason: "pending", sampleUpdated });

      if (conversations.length === 0) {
        finished = true;
        stopReason = "empty";
      } else {
        let stoppedMidPage = false;
        const alreadyMerged = await getAlreadyMergedRawConversations(
          prisma,
          page,
          conversations
        );
        for (const raw of conversations) {
          if (Date.now() - startedAt > BACKFILL_TIME_BUDGET_MS - 3000) {
            stoppedMidPage = true;
            stopReason = "time";
            break;
          }
          const updatedAt = raw.updated_time ? new Date(raw.updated_time) : null;
          if (updatedAt && updatedAt < cutoff) {
            finished = true;
            stopReason = "cutoff";
            stoppedAtUpdated = raw.updated_time ?? null;
            break;
          }
          // Bo qua hop nhat day du neu hoi thoai da xong (re, nhanh) —
          // neu khong moi lan goi lai se hop nhat lai tu dau trang.
          if (alreadyMerged.has(raw)) {
            result.processedConversations++;
            result.skippedConversations++;
            result.scannedMessages += (raw.messages?.data || []).length;
            continue;
          }
          await mergeRawConversation(prisma, page, raw);
          result.processedConversations++;
          result.scannedMessages += (raw.messages?.data || []).length;
        }

        if (finished) {
          // Da gap hoi thoai cu hon 5 ngay (hoac het trang) -> Trang xong.
          if (stopReason === "ok") stopReason = "cutoff";
        } else if (stoppedMidPage) {
          // Dung giua trang: lay lai trang nay tu dau lan sau (merge upsert).
          remaining[page.pageId] = after ?? BACKFILL_CURSOR_START;
        } else if (nextAfter) {
          remaining[page.pageId] = nextAfter;
          stopReason = "more-pages";
        } else {
          finished = true;
          stopReason = "nomore";
        }
      }
      const dbg = result.debug!.pages[result.debug!.pages.length - 1];
      if (dbg) {
        dbg.stopReason = stopReason;
        if (stoppedAtUpdated) dbg.stoppedAtUpdated = stoppedAtUpdated;
      }
    } catch (err) {
      console.error("[backfill] loi lay trang hoi thoai:", page.pageId, err);
      // Thu lai trang nay lan sau.
      remaining[page.pageId] = after ?? BACKFILL_CURSOR_START;
      const dbg = result.debug!.pages[result.debug!.pages.length - 1];
      if (dbg) dbg.stopReason = "error";
    }

    if (!finished && !(page.pageId in remaining)) {
      remaining[page.pageId] = after ?? BACKFILL_CURSOR_START;
    }
  }

  result.nextCursor = encodeBackfillCursor(remaining);
  result.done = result.nextCursor === null;
  result.incomplete = !result.done;
  return result;
}

// ---------------------------------------------------------------------------
// BINH LUAN FACEBOOK VAO HOP THU (03/12, theo yeu cau cua anh)
// ---------------------------------------------------------------------------
// Meta khong tra danh tinh nguoi binh luan (truong `from` vang voi token
// hien tai) nen khong the nhom binh luan theo nguoi. Quy uoc: 1 hoi thoai
// cho moi bai viet co binh luan, id `fb_comment_<postId>`, khach hang dai
// dien la bai viet (`fb_post_<postId>`, ten = trich doan noi dung bai).
// Binh luan cua Trang (tra loi) co senderType AGENT, binh luan cua khach
// co senderType CUSTOMER, ten hien "Nguoi dung Facebook" (nhu trang Bai
// viet). Khoi "nguon" (bai viet/video) duoc luu vao adOrPostTitle /
// adOrPostThumbnail / adOrPostType de khung chat hien khoi nguon.
// Dong bo: lay 50 bai moi nhat/trang, chi goi getPostComments khi so luong
// binh luan doi (luu trong AppConfig fb_post_comment_count_<postId>).
// MO RONG 03/12 (theo yeu cau cua anh): gom them 2 nguon bai ads:
//  (a) bai chua dang / dark post cua Trang — lay qua /posts?include_hidden=true
//      (getPagePostsIncludingHidden, chi giu is_published===false). Dark post
//      la bai cua chinh Trang nen doc duoc bang Page token hien co.
//  (b) Page-first: feed/published_posts/posts?include_hidden/ads_posts/
//      promotable_posts bang Page token. Quang cao do tai khoan khac chay
//      van tao bai mang danh tinh Page, nen khong can dang nhap tai khoan
//      quang cao do. Marketing API/ads_read chi la enrichment tuy chon de
//      biet ten quang cao/chien dich khi tai khoan cua anh co quyen.
// Ca 3 nguon gop lai, khu trung theo post.id, roi chay CHUNG mot co che
// phat hien doi (total_count) + mot quy uoc 1 hoi thoai / 1 bai viet nhu cu.
// Cooldown rieng 10 phut (fb_comments_last_synced_at) de khong ton quota
// Graph khi poll tu dong; nut Dong bo tay goi voi force=true.
// Webhook feed la duong chinh cho dark post khong lo qua Page edge:
// Meta day post_id/comment_id, app doc dung bai/binh luan bang Page token
// va ingest ngay su kien do. Manual sync la luoi quet Page + marker loi.
const COMMENTS_SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const COMMENTS_POSTS_LIMIT = 50;
const COMMENTS_FETCH_LIMIT = 100;

export interface CommentsSyncPageResult {
  pageId: string;
  pageName: string;
  posts: number;
  hiddenPosts: number;
  adPosts: number;
  adsConfigured: boolean;
  changedPosts: number;
  threads: number;
  comments: number;
  newAdComments: number;
  pageEdges?: Array<{ edge: string; count: number; error?: string }>;
  error?: string;
  errors: string[];
}

export interface AdsSyncSummary {
  configured: boolean;
  state: string;
  warning: string;
  accounts: number;
  adPosts: number;
  newComments: number;
  errors: string[];
}

export interface CommentsSyncResult {
  threads: number;
  comments: number;
  newAdComments: number;
  adPosts: number;
  ads: AdsSyncSummary;
  skippedCooldown?: boolean;
  incomplete: boolean;
  pages: CommentsSyncPageResult[];
  error?: string;
  warnings: string[];
}

let inFlightCommentsSyncPromise: Promise<CommentsSyncResult> | null = null;

function postSourceType(post: any): string {
  const permalink = post.permalink_url || "";
  const atts = post.attachments?.data || [];
  if (atts.some((a: any) => a.media_type === "video") || permalink.includes("/reel/")) return "video";
  if (atts.length > 0) return "photo";
  return "post";
}

function postExcerpt(post: any, maxLen = 120): string {
  const text = String(post.message || "").replace(/\s+/g, " ").trim();
  return text ? (text.length > maxLen ? text.slice(0, maxLen - 1) + "…" : text) : "";
}

export interface CommentSourceMeta {
  sourceKind: "comment" | "ad_comment" | "dark_post_comment";
  adNames?: string[];
  campaignNames?: string[];
  adAccountIds?: string[];
}

async function hookPhoneOrder(
  page: { pageId: string; pageName: string },
  conversationId: string,
  commentId: string,
  phone: string,
  createdAt: Date,
  customer?: { customerId: string; customerName: string }
): Promise<void> {
  const resolved = customer || (await resolvePhoneCustomer(phone));
  if (!resolved) return;
  const autoRes = await maybeCreateOrderFromPhone({
    customerId: resolved.customerId,
    customerName: resolved.customerName,
    phoneRaw: phone,
    conversationId,
    pageId: page.pageId,
    pageName: page.pageName,
    messageCreatedAt: createdAt,
    source: "facebook",
    creationSource: "auto_phone_comment",
  });
  if (!autoRes.created && autoRes.reason && autoRes.reason !== "has-open-order") {
    console.log(`[auto-order] khong tao don tu binh luan ${commentId}: ${autoRes.reason}`);
  }
}

async function mergePostComments(
  prisma: any,
  page: { pageId: string; pageName: string },
  post: any,
  commentsInput: any[],
  sourceMeta: CommentSourceMeta = { sourceKind: "comment" },
  fetchComplete = true
): Promise<number> {
  const postId = String(post.id);
  const legacyConversationId = `fb_comment_${postId}`;
  const permalink = post.permalink_url || "";
  const excerpt = postExcerpt(post);
  const thumbnail = post.full_picture || "";
  const sourceType = postSourceType(post);
  const sourceFields = {
    sourceKind: sourceMeta.sourceKind,
    adNames: sourceMeta.adNames?.length ? sourceMeta.adNames : Prisma.DbNull,
    campaignNames: sourceMeta.campaignNames?.length ? sourceMeta.campaignNames : Prisma.DbNull,
    adAccountIds: sourceMeta.adAccountIds?.length ? sourceMeta.adAccountIds : Prisma.DbNull,
  };

  await prisma.channel.upsert({
    where: { id: `fb_${page.pageId}` },
    create: {
      id: `fb_${page.pageId}`, type: "FACEBOOK_PAGE", name: page.pageName,
      externalId: page.pageId, avatar: "", accessToken: "", isConnected: true, isCombined: true,
    },
    update: {},
  });

  // Existing rows carry authoritative sender identity from webhook even
  // when a later Graph fetch omits `from`. Feed that knowledge back into
  // thread assignment so a Page reply never becomes a new "customer".
  const inputIds = dedupeComments(commentsInput).map((c: any) => String(c.id));
  const existingInputRows = inputIds.length
    ? await prisma.message.findMany({
        where: { id: { in: inputIds } },
        select: {
          id: true, conversationId: true, content: true, senderType: true,
          senderName: true, senderExternalId: true, commentParentId: true,
          commentRootId: true, createdAt: true, detectedPhones: true,
        },
      })
    : [];
  const existingById = new Map<string, any>(existingInputRows.map((m: any) => [m.id, m]));
  const enrichedInput = dedupeComments(commentsInput).map((c: any) => {
    const old = existingById.get(String(c.id));
    if (!old) return c;
    return {
      ...c,
      parent: c.parent || (old.commentParentId ? { id: old.commentParentId } : undefined),
      _knownSenderType: old.senderType,
      _knownFromId:
        old.senderExternalId ||
        (old.senderType === "AGENT" ? page.pageId : ""),
      _knownFromName: old.senderName || "",
    };
  });

  // On a complete fetch, comments that vanished from Graph are moved to
  // their own customer thread and soft-marked deleted instead of being
  // left behind in the legacy grouped conversation.
  let allComments = enrichedInput;
  const postConversations = await prisma.conversation.findMany({
    where: {
      OR: [{ id: legacyConversationId }, { adOrPostId: postId, id: { startsWith: "fb_comment_" } }],
    },
    include: { tags: true },
  });
  const legacyConv = postConversations.find((c: any) => c.id === legacyConversationId);
  if (fetchComplete && postConversations.length) {
    const seen = new Set(inputIds);
    const staleRows = await prisma.message.findMany({
      where: {
        conversationId: { in: postConversations.map((c: any) => c.id) },
        id: { notIn: inputIds.length ? inputIds : ["__none__"] },
      },
      select: {
        id: true, conversationId: true, content: true, senderType: true,
        senderName: true, senderExternalId: true, commentParentId: true,
        commentRootId: true, createdAt: true, detectedPhones: true,
      },
    });
    const staleComments = staleRows
      .filter((m: any) => !String(m.id).startsWith("private_reply_") && !String(m.id).startsWith("spx_event_"))
      .map((m: any) => ({
        id: m.id,
        message: String(m.content || "").replace(/^\[Bình luận đã (?:xóa|ẩn)\]\s*/, ""),
        created_time: m.createdAt,
        parent: m.commentParentId ? { id: m.commentParentId } : undefined,
        _knownSenderType: m.senderType,
        _knownFromId: m.senderExternalId || (m.senderType === "AGENT" ? page.pageId : ""),
        _knownFromName: m.senderName || "",
        _staleDeleted: true,
      }));
    for (const row of staleRows) existingById.set(row.id, row);
    allComments = [...enrichedInput, ...staleComments];
  }

  const assigned = assignCommentThreads(allComments, page.pageId);
  const groups = new Map<string, any[]>();
  for (const comment of assigned) {
    const list = groups.get(comment._threadKey) || [];
    list.push(comment);
    groups.set(comment._threadKey, list);
  }

  let insertedNew = 0;
  const touchedConversationIds = new Set<string>();

  for (const [threadKey, groupComments] of groups) {
    const sorted = [...groupComments].sort(
      (a, b) =>
        new Date(a.created_time || 0).getTime() - new Date(b.created_time || 0).getTime() ||
        (a.parent ? 1 : 0) - (b.parent ? 1 : 0)
    );
    const customerComments = sorted.filter((c: any) => !c._isPageComment);
    // Retention 7 ngay (anh chot 29/12/2026): nhom binh luan ma binh
    // luan khach moi nhat da qua 7 ngay thi khong nap lai, tranh xoa
    // xong dong bo keo ve lai. Khach/don da tao van giu nguyen.
    const latestCustomerMs = customerComments.reduce(
      (max: number, c: any) => Math.max(max, new Date(c.created_time || 0).getTime() || 0),
      0
    );
    if (latestCustomerMs && latestCustomerMs < Date.now() - 7 * 24 * 60 * 60 * 1000) continue;
    const identityComment = customerComments.find((c: any) => c.from?.id || c._knownFromId);
    const commenterId = identityComment
      ? String(identityComment.from?.id || identityComment._knownFromId)
      : null;
    const customerName =
      identityComment?.from?.name ||
      identityComment?._knownFromName ||
      (threadKey.startsWith("page:") ? page.pageName : "Khách bình luận");
    const avatar =
      identityComment?.from?.picture?.data?.url ||
      identityComment?.from?.picture?.url ||
      uiAvatar(customerName);
    const customerId = commentCustomerId(page.pageId, threadKey);
    const conversationId = commentConversationId(page.pageId, postId, threadKey);
    touchedConversationIds.add(conversationId);

    let customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
      customer = await prisma.customer.upsert({
        where: { id: customerId },
        create: {
          id: customerId, name: customerName, phone: null, carrier: "Khác",
          avatar, fbUserPsid: null, fbGlobalUid: commenterId,
          fbProfileUrl: commenterId ? `https://www.facebook.com/${commenterId}` : null,
          fbThreadUrl: null, province: "", district: "", ward: "",
          detailAddress: "", fullAddress: null, totalOrders: 0,
          totalSpent: 0, returnRate: 0, isBlacklisted: false,
        },
        update: {},
      });
    } else {
      const patch: any = {};
      if (
        customerName &&
        customerName !== "Khách bình luận" &&
        (!customer.name || ["Khách bình luận", "Người dùng Facebook", "Khách Hàng Facebook"].includes(customer.name))
      ) patch.name = customerName;
      if (avatar && (!customer.avatar || customer.avatar.includes("ui-avatars.com"))) patch.avatar = avatar;
      if (commenterId && !customer.fbGlobalUid) patch.fbGlobalUid = commenterId;
      if (Object.keys(patch).length) {
        customer = await prisma.customer.update({ where: { id: customerId }, data: patch });
      }
    }

    let existingConv = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { tags: true },
    });
    const createdConvHere = !existingConv;
    if (!existingConv) {
      await prisma.conversation.upsert({
        where: { id: conversationId },
        create: {
          id: conversationId, channelId: `fb_${page.pageId}`, customerId,
          assignedToName: legacyConv?.assignedToName || "Sale Trực Tuyến",
          status: legacyConv?.status || "OPEN",
          snippet: "Bình luận trên bài viết",
          lastMessageAt: new Date(sorted[0]?.created_time || post.created_time || Date.now()),
          unreadCount: 0, hasPhone: false, hasOrder: false, isAiAgentActive: false,
          staffReadAt: legacyConv?.staffReadAt || null,
          adOrPostId: postId, adOrPostUrl: permalink || null,
          adOrPostTitle: excerpt || null, adOrPostThumbnail: thumbnail || null,
          adOrPostType: sourceType, commenterExternalId: commenterId,
          commentRootId: sorted[0]?._commentRootId || null, ...sourceFields,
        },
        update: {},
      });
      existingConv = await prisma.conversation.findUnique({
        where: { id: conversationId },
        include: { tags: true },
      });
      // Preserve tags from the legacy grouped thread on every split thread.
      for (const tag of legacyConv?.tags || []) {
        await prisma.conversationTag.upsert({
          where: { conversationId_tagId: { conversationId, tagId: tag.tagId } },
          create: { conversationId, tagId: tag.tagId },
          update: {},
        }).catch(() => {});
      }
    }

    let seq = await nextSeq(prisma, conversationId);
    let latestCreated: Date | null = null;
    let latestContent = "";
    let latestCustomerCreated: Date | null = null;
    let latestCustomerContent = "";
    let firstPhone: string | null = null;
    const insertedCustomerTimes: Date[] = [];
    let changed = createdConvHere;

    for (const c of sorted) {
      const msgId = String(c.id);
      const isFromPage = Boolean(c._isPageComment);
      const rawText = String(c.message || "").trim();
      if (!rawText && !c.is_hidden && !c._staleDeleted) continue;
      const createdAt = c.created_time ? new Date(c.created_time) : new Date();
      const existing = existingById.get(msgId);
      const senderExternalId = isFromPage
        ? page.pageId
        : String(c.from?.id || c._knownFromId || "") || null;
      const knownName = c._knownFromName && !["Người dùng Facebook", "Khách Hàng Facebook"].includes(c._knownFromName)
        ? c._knownFromName
        : null;
      const senderName = isFromPage
        ? page.pageName
        : c.from?.name || knownName || customerName;
      const phones = !isFromPage ? extractPhonesFromText(rawText) : [];
      if (!firstPhone && phones.length) firstPhone = phones[0];
      if (!latestCreated || createdAt.getTime() >= latestCreated.getTime()) {
        latestCreated = createdAt;
        latestContent = rawText;
      }
      if (!isFromPage && rawText && (!latestCustomerCreated || createdAt.getTime() >= latestCustomerCreated.getTime())) {
        latestCustomerCreated = createdAt;
        latestCustomerContent = rawText;
      }

      if (c.is_hidden || c._staleDeleted) {
        const marker = c.is_hidden ? "[Bình luận đã ẩn]" : "[Bình luận đã bị xóa]";
        const content = rawText.startsWith(marker) ? rawText : `${marker} ${rawText}`.trim();
        if (existing) {
          await prisma.message.update({
            where: { id: msgId },
            data: {
              conversationId, content, senderType: isFromPage ? "AGENT" : "CUSTOMER",
              senderName, senderExternalId,
              commentParentId: c._commentParentId, commentRootId: c._commentRootId,
            },
          }).catch(() => {});
          changed = true;
        }
        continue;
      }

      if (existing) {
        const patch: any = {
          conversationId,
          senderType: isFromPage ? "AGENT" : "CUSTOMER",
          senderName, senderExternalId,
          commentParentId: c._commentParentId, commentRootId: c._commentRootId,
        };
        if (existing.content !== rawText) {
          patch.content = rawText;
          patch.isPhoneDetected = phones.length > 0;
          patch.detectedPhones = phones;
        }
        await prisma.message.update({ where: { id: msgId }, data: patch }).catch(() => {});
        if (existing.conversationId !== conversationId || existing.content !== rawText) changed = true;
        if (!isFromPage && phones.length && existing.content !== rawText) {
          await hookPhoneOrder(page, conversationId, msgId, phones[0], createdAt, {
            customerId, customerName: customer.name || customerName,
          });
        }
        continue;
      }

      try {
        await prisma.message.create({
          data: {
            id: msgId, conversationId,
            senderType: isFromPage ? "AGENT" : "CUSTOMER",
            senderName, senderExternalId,
            commentParentId: c._commentParentId, commentRootId: c._commentRootId,
            content: rawText, attachments: null, seq: seq++,
            isPhoneDetected: phones.length > 0, detectedPhones: phones,
            detectedAddress: null, externalMsgId: msgId, isRead: false, createdAt,
          },
        });
      } catch (e: any) {
        if (e?.code === "P2002") continue;
        throw e;
      }
      existingById.set(msgId, { id: msgId, conversationId, content: rawText });
      insertedNew++;
      changed = true;
      if (!isFromPage) insertedCustomerTimes.push(createdAt);
      if (!isFromPage && phones.length) {
        await hookPhoneOrder(page, conversationId, msgId, phones[0], createdAt, {
          customerId, customerName: customer.name || customerName,
        });
      }
    }

    if (firstPhone && !customer.phone) {
      customer = await prisma.customer.update({
        where: { id: customerId },
        data: { phone: firstPhone, carrier: detectCarrier(firstPhone) as TelecomCarrier },
      });
    }
    const phoneForOrder = firstPhone || customer.phone || null;
    const orderExists = await prisma.order.findFirst({
      where: {
        OR: [
          { customerId },
          ...(phoneForOrder ? [{ customerPhone: phoneForOrder }] : []),
        ],
      },
      select: { id: true },
    }).catch(() => null);

    // Re-sequence after migration so ordering is stable inside the thread.
    const threadRows = await prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: "asc" }, { seq: "asc" }, { id: "asc" }],
      select: { id: true, seq: true },
    });
    for (let i = 0; i < threadRows.length; i++) {
      if (threadRows[i].seq !== i) {
        await prisma.message.update({ where: { id: threadRows[i].id }, data: { seq: i } }).catch(() => {});
      }
    }

    const staffReadAt = existingConv.staffReadAt || legacyConv?.staffReadAt || null;
    let unreadCount = existingConv.unreadCount || 0;
    if (createdConvHere && legacyConv) {
      unreadCount = staffReadAt
        ? customerComments.filter(
            (c: any) => new Date(c.created_time || 0).getTime() > new Date(staffReadAt).getTime()
          ).length
        : legacyConv.unreadCount > 0
          ? customerComments.length
          : 0;
    } else if (insertedCustomerTimes.length) {
      unreadCount = nextUnreadCount({
        existingUnreadCount: existingConv.unreadCount,
        staffReadAt,
        previousLastMessageAt: existingConv.lastMessageAt,
        insertedCustomerMessageTimes: insertedCustomerTimes,
      });
    }

    if (changed || insertedCustomerTimes.length || commentSourceRank(sourceMeta.sourceKind) > commentSourceRank(existingConv.sourceKind)) {
      await prisma.conversation.update({
        where: { id: conversationId },
        data: {
          customerId,
          snippet: latestCustomerContent || latestContent || existingConv.snippet,
          lastMessageAt: latestCreated || existingConv.lastMessageAt,
          unreadCount,
          staffReadAt,
          hasPhone: Boolean(existingConv.hasPhone || firstPhone || customer.phone),
          hasOrder: Boolean(existingConv.hasOrder || orderExists),
          commenterExternalId: commenterId,
          commentRootId: sorted[0]?._commentRootId || existingConv.commentRootId || null,
          adOrPostId: postId, adOrPostUrl: permalink || null,
          adOrPostTitle: excerpt || existingConv.adOrPostTitle || null,
          adOrPostThumbnail: thumbnail || existingConv.adOrPostThumbnail || null,
          adOrPostType: sourceType,
          ...(commentSourceRank(existingConv.sourceKind) > commentSourceRank(sourceMeta.sourceKind)
            ? {}
            : {
                ...sourceFields,
                ...(sourceMeta.adNames?.length ? {} : { adNames: existingConv.adNames || Prisma.DbNull }),
                ...(sourceMeta.campaignNames?.length ? {} : { campaignNames: existingConv.campaignNames || Prisma.DbNull }),
                ...(sourceMeta.adAccountIds?.length ? {} : { adAccountIds: existingConv.adAccountIds || Prisma.DbNull }),
              }),
        },
      });
    }
  }

  // Remove legacy/merged threads only after every message has moved.
  for (const conv of postConversations) {
    if (touchedConversationIds.has(conv.id)) continue;
    const remaining = await prisma.message.count({ where: { conversationId: conv.id } });
    if (remaining === 0) {
      await prisma.conversation.delete({ where: { id: conv.id } }).catch(() => {});
    }
  }
  return insertedNew;
}

/**
 * Record feed events only as a retry marker when direct ingest fails.
 * Dedupe by comment id in AppConfig; markers never trigger a scan.
 */
export async function recordFeedCommentEvents(entries: any[]): Promise<number> {
  const events = (entries || []).flatMap((entry) => extractFeedCommentEvents(entry));
  if (events.length === 0) return 0;
  const prisma = getPrisma();
  const key = "fb_feed_comment_pending";
  const row = await prisma.appConfig.findUnique({ where: { key } }).catch(() => null);
  let pending: any[] = [];
  try {
    pending = row?.value ? JSON.parse(row.value) : [];
  } catch {
    pending = [];
  }
  const seen = new Set(pending.map((e: any) => e.commentId));
  let added = 0;
  for (const event of events) {
    if (seen.has(event.commentId)) continue;
    seen.add(event.commentId);
    pending.push({ ...event, receivedAt: new Date().toISOString() });
    added++;
  }
  pending = pending.slice(-200);
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value: JSON.stringify(pending) },
    update: { value: JSON.stringify(pending) },
  });
  await prisma.appConfig.upsert({
    where: { key: "fb_feed_comment_last_event_at" },
    create: { key: "fb_feed_comment_last_event_at", value: new Date().toISOString() },
    update: { value: new Date().toISOString() },
  }).catch(() => {});
  return added;
}


const inFlightFeedIngest = new Map<string, Promise<any>>();

async function removeFeedMarkers(commentIds: string[]): Promise<void> {
  if (!commentIds.length) return;
  const prisma = getPrisma();
  const key = "fb_feed_comment_pending";
  const row = await prisma.appConfig.findUnique({ where: { key } }).catch(() => null);
  let pending: any[] = [];
  try { pending = row?.value ? JSON.parse(row.value) : []; } catch { pending = []; }
  const done = new Set(commentIds);
  pending = pending.filter((e: any) => !done.has(e.commentId));
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value: JSON.stringify(pending) },
    update: { value: JSON.stringify(pending) },
  }).catch(() => {});
}

/**
 * Directly ingest exactly the comment(s) Meta pushed via feed webhook.
 * This is event handling, not automatic/global sync: one Page token,
 * one post, deduped comments/replies and the existing phone-order hook.
 */
export async function ingestFeedCommentEvents(entries: any[]): Promise<{
  events: number;
  inserted: number;
  processedCommentIds: string[];
  errors: string[];
}> {
  const events = (entries || []).flatMap((entry) =>
    Array.isArray(entry?.changes) ? extractFeedCommentEvents(entry) : [entry]
  ).filter((e: any) => e?.pageId && e?.commentId);
  if (!events.length) return { events: 0, inserted: 0, processedCommentIds: [], errors: [] };

  const config = await getFbWebhookConfig();
  const pages = (config.connectedPages || []).filter((p) => p.isActive && p.pageAccessToken && p.pageId);
  const fallbackPage = config.pageId && config.pageAccessToken
    ? [{ pageId: config.pageId, pageName: config.pageName || "Fanpage Facebook", pageAccessToken: config.pageAccessToken, isActive: true }]
    : [];
  const pageById = new Map([...fallbackPage, ...pages].map((p: any) => [p.pageId, p]));
  const prisma = getPrisma();
  let inserted = 0;
  const processed: string[] = [];
  const errors: string[] = [];

  for (const group of groupFeedCommentEvents(events)) {
    const page: any = pageById.get(group.pageId);
    if (!page) {
      errors.push(`Trang ${group.pageId} chưa kết nối Page token.`);
      continue;
    }
    const lockKey = `${group.pageId}:${group.postId || group.events[0].commentId}`;
    const run = async () => {
      let post: any = null;
      let postId = group.postId;
      // A reply webhook can omit post_id in some payload variants. The
      // comment node/parent still lets us recover enough to ingest, but
      // without a post id we cannot safely choose a conversation.
      if (postId) {
        post = await metaClient.getPostById(postId, page.pageAccessToken).catch(() => null);
      }
      if (!postId) throw new Error("Webhook bình luận thiếu post_id.");
      if (!post) {
        post = {
          id: postId,
          message: "",
          created_time: group.events[0]?.createdTime
            ? new Date(group.events[0].createdTime).toISOString()
            : new Date().toISOString(),
          permalink_url: `https://www.facebook.com/${postId}`,
          from: { id: group.pageId, name: page.pageName },
        };
      }
      if (!pagePostBelongsToPage(post, group.pageId)) {
        throw new Error(`Bài ${postId} không thuộc Trang ${page.pageName}.`);
      }

      let detailed: { comments: any[]; truncated: boolean; fetched: number } | null = null;
      try {
        detailed = await metaClient.getAllPostCommentsDetailed(postId, page.pageAccessToken, 500);
      } catch {
        detailed = null;
      }
      let comments = detailed?.comments || [];
      // Ensure the exact pushed comment is present even if the post edge
      // is eventually consistent or the comment was just hidden/removed.
      for (const event of group.events) {
        if (comments.some((c: any) => String(c.id) === event.commentId)) continue;
        let comment: any = null;
        try {
          comment = await metaClient.getCommentById(event.commentId, page.pageAccessToken);
        } catch {
          comment = null;
        }
        if (!comment && (event.message || ["remove", "hide"].includes(event.verb))) {
          comment = {
            id: event.commentId,
            message: event.message || "[Bình luận đã bị xóa]",
            created_time: event.createdTime ? new Date(event.createdTime).toISOString() : new Date().toISOString(),
            from: event.fromId ? { id: event.fromId, name: event.fromName || undefined } : undefined,
            parent: event.parentId ? { id: event.parentId } : undefined,
            is_hidden: ["remove", "hide"].includes(event.verb),
          };
        }
        if (comment) {
          // Webhook from.id is authoritative for Page-vs-customer when
          // Graph omits comment.from.
          if (!comment.from?.id && event.fromId) {
            comment.from = { id: event.fromId, name: event.fromName || undefined };
          }
          comments.push(comment);
        }
      }
      if (!comments.length) throw new Error(`Không đọc được bình luận của bài ${postId}.`);

      const sourceKind = classifyPagePostSource(post, "");
      const merged = await mergePostComments(
        prisma,
        page,
        post,
        comments,
        { sourceKind },
        Boolean(detailed && !detailed.truncated)
      );
      const total = post.comments?.summary?.total_count;
      if (detailed && typeof total === "number" && shouldSealCommentCount({
        truncated: detailed.truncated, fetched: detailed.fetched, total,
      })) {
        await prisma.appConfig.upsert({
          where: { key: `fb_post_comment_count_${postId}` },
          create: { key: `fb_post_comment_count_${postId}`, value: String(total) },
          update: { value: String(total) },
        }).catch(() => {});
      }
      return merged;
    };

    try {
      let promise = inFlightFeedIngest.get(lockKey);
      if (!promise) {
        promise = run().finally(() => inFlightFeedIngest.delete(lockKey));
        inFlightFeedIngest.set(lockKey, promise);
      }
      inserted += await promise;
      processed.push(...group.events.map((e: any) => e.commentId));
    } catch (err: any) {
      errors.push(sanitizeMetaError(err, [page.pageAccessToken]));
    }
  }

  if (processed.length) await removeFeedMarkers(processed);
  const failedEvents = events.filter((e: any) => !processed.includes(e.commentId));
  if (failedEvents.length) {
    await recordFeedCommentEvents(
      failedEvents.map((e: any) => ({
        id: e.pageId,
        changes: [{
          field: "feed",
          value: {
            item: "comment",
            comment_id: e.commentId,
            post_id: e.postId,
            parent_id: e.parentId,
            verb: e.verb,
            message: e.message,
            from: e.fromId ? { id: e.fromId, name: e.fromName } : undefined,
            created_time: e.createdTime ? Math.floor(e.createdTime / 1000) : undefined,
          },
        }],
      }))
    ).catch(() => {});
  }
  return { events: events.length, inserted, processedCommentIds: processed, errors };
}

export async function syncCommentsFromMeta(
  force = false
): Promise<CommentsSyncResult> {
  if (inFlightCommentsSyncPromise) return inFlightCommentsSyncPromise;
  inFlightCommentsSyncPromise = (async (): Promise<CommentsSyncResult> => {
    const prisma = getPrisma();
    const config = await getFbWebhookConfig();
    const allPages = (config.connectedPages || []).filter(
      (p) => p.isActive && p.pageAccessToken && p.pageId
    );
    const pagesToSync =
      allPages.length > 0
        ? allPages
        : config.pageAccessToken && config.pageId
          ? [
              {
                pageId: config.pageId,
                pageName: config.pageName || "Fanpage Facebook",
                pageAccessToken: config.pageAccessToken,
                pageAvatar: config.pageAvatar || "",
                isActive: true,
              },
            ]
          : [];
    const adsConfig = await getAdsConfig().catch(() => null);
    const adsStatus = adsConfig
      ? publicAdsStatus(adsConfig)
      : {
          configured: false,
          state: "not_configured",
          warning: "",
          accountIds: [],
        };
    const adsSummary: AdsSyncSummary = {
      configured: Boolean(adsStatus.configured),
      state: adsStatus.state,
      warning: adsStatus.warning || "",
      accounts: adsStatus.accountIds?.length || 0,
      adPosts: 0,
      newComments: 0,
      errors: [],
    };
    const emptyResult = (error?: string): CommentsSyncResult => ({
      incomplete: Boolean(error),
      threads: 0,
      comments: 0,
      newAdComments: 0,
      adPosts: 0,
      ads: adsSummary,
      pages: [],
      error,
      warnings: [],
    });
    if (pagesToSync.length === 0) return emptyResult("no-connected-page");
    if (!force) {
      const lastRow = await prisma.appConfig.findUnique({ where: { key: "fb_comments_last_synced_at" } });
      if (lastRow?.value) {
        const lastMs = new Date(lastRow.value).getTime();
        if (!Number.isNaN(lastMs) && Date.now() - lastMs < COMMENTS_SYNC_COOLDOWN_MS) {
          return { ...emptyResult(), skippedCooldown: true, incomplete: true };
        }
      }
    }

    let threads = 0;
    let comments = 0;
    const pageResults: CommentsSyncPageResult[] = [];
    const warnings: string[] = [];
    let syncError: string | undefined;

    try {
      // Retry exact feed events whose direct webhook ingest failed.
      // This is part of explicit manual sync; no background scan starts.
      const pendingRow = await prisma.appConfig.findUnique({
        where: { key: "fb_feed_comment_pending" },
      }).catch(() => null);
      let pendingEvents: any[] = [];
      try { pendingEvents = pendingRow?.value ? JSON.parse(pendingRow.value) : []; } catch { pendingEvents = []; }
      if (pendingEvents.length) {
        const pendingResult = await ingestFeedCommentEvents(pendingEvents);
        comments += pendingResult.inserted;
        if (pendingResult.errors.length) warnings.push(...pendingResult.errors);
      }

      // --- Optional ads enrichment ONCE per account (not Page-first) ---
      const knownPageIds = pagesToSync.map((p) => p.pageId);
      const pageById = new Map(pagesToSync.map((p) => [p.pageId, p]));
      const adStoriesByPage = new Map<string, any[]>();
      if (adsConfig?.userToken && adsConfig.accountIds.length > 0) {
        const allStories: any[] = [];
        for (const accountId of adsConfig.accountIds) {
          try {
            const result = await metaClient.getAdsForAccount(accountId, adsConfig.userToken);
            allStories.push(...result.stories);
            if (result.truncated) {
              const msg = `Tài khoản quảng cáo ${accountId}: quá nhiều quảng cáo, chỉ quét ${result.scanned} quảng cáo đầu.`;
              adsSummary.errors.push(msg);
            }
          } catch (err: any) {
            const msg = `Tài khoản quảng cáo ${accountId}: ${sanitizeMetaError(err, [adsConfig.userToken])}`;
            adsSummary.errors.push(msg);
            console.error("[ads-sync] account failed:", accountId, sanitizeMetaError(err, [adsConfig.userToken]));
          }
        }
        for (const story of dedupeAdStories(allStories)) {
          // Resolve the owning Page before fetching comments so a story
          // is never assigned to the wrong channel. When the spec/prefix
          // does not identify a connected Page, try each Page token and
          // accept only a post whose from.id is a connected Page.
          let pageId = resolveStoryPageId(story, null, knownPageIds);
          let post: any = null;
          const candidatePages = pageId
            ? [pageById.get(pageId)!]
            : pagesToSync;
          for (const candidate of candidatePages) {
            try {
              const fetched = await metaClient.getPostByIdDetailed(
                story.storyId,
                candidate.pageAccessToken
              );
              const resolved = resolveStoryPageId(story, fetched, knownPageIds);
              if (resolved) {
                pageId = resolved;
                post = fetched;
                break;
              }
            } catch (err: any) {
              const msg = `Bài quảng cáo ${story.storyId}: ${sanitizeMetaError(err)}`;
              adsSummary.errors.push(msg);
            }
          }
          if (!pageId || !post) {
            const msg = `Bài quảng cáo ${story.storyId} không thuộc 2 Trang đã kết nối hoặc không đọc được, đã bỏ qua.`;
            adsSummary.errors.push(msg);
            continue;
          }
          const list = adStoriesByPage.get(pageId) || [];
          list.push({ story, post });
          adStoriesByPage.set(pageId, list);
        }
      }

      for (const page of pagesToSync) {
        const pageResult: CommentsSyncPageResult = {
          pageId: page.pageId,
          pageName: page.pageName,
          posts: 0,
          hiddenPosts: 0,
          adPosts: 0,
          adsConfigured: adsSummary.configured,
          changedPosts: 0,
          threads: 0,
          comments: 0,
          newAdComments: 0,
          errors: [],
        };
        pageResults.push(pageResult);
        const postMap = new Map<string, { post: any; sourceMeta: CommentSourceMeta }>();
        const addPost = (post: any, sourceMeta: CommentSourceMeta) => {
          if (!post?.id || !pagePostBelongsToPage(post, page.pageId)) return;
          const id = String(post.id);
          const existing = postMap.get(id);
          if (!existing) {
            postMap.set(id, { post, sourceMeta });
            return;
          }
          const mergedPost = {
            ...existing.post,
            ...post,
            message: post.message || existing.post.message,
            permalink_url: post.permalink_url || existing.post.permalink_url,
            full_picture: post.full_picture || existing.post.full_picture,
            comments: post.comments?.summary ? post.comments : existing.post.comments,
            from: post.from || existing.post.from,
          };
          const mergedMeta =
            commentSourceRank(sourceMeta.sourceKind) > commentSourceRank(existing.sourceMeta.sourceKind)
              ? { ...existing.sourceMeta, ...sourceMeta }
              : {
                  ...sourceMeta,
                  ...existing.sourceMeta,
                  adNames: existing.sourceMeta.adNames?.length ? existing.sourceMeta.adNames : sourceMeta.adNames,
                  campaignNames: existing.sourceMeta.campaignNames?.length ? existing.sourceMeta.campaignNames : sourceMeta.campaignNames,
                  adAccountIds: existing.sourceMeta.adAccountIds?.length ? existing.sourceMeta.adAccountIds : sourceMeta.adAccountIds,
                };
          postMap.set(id, { post: mergedPost, sourceMeta: mergedMeta });
        };

        // Page-first discovery: no ads_read/ad-account login required.
        // Each edge is best-effort; only a total Page-token failure is
        // surfaced, because some edges legitimately reject this token.
        const discovery = await metaClient.getPageCommentDiscovery(
          page.pageId,
          page.pageAccessToken
        );
        pageResult.pageEdges = discovery.edgeStats;
        for (const { post, edge } of discovery.entries) {
          addPost(post, { sourceKind: classifyPagePostSource(post, edge) });
        }
        pageResult.hiddenPosts = [...postMap.values()].filter(
          ({ post }) => post.is_published === false
        ).length;
        if (discovery.entries.length === 0 && discovery.edgeStats.every((x) => x.error)) {
          const msg = `Không đọc được bài của Trang bằng Page token: ${discovery.edgeStats.map((x) => `${x.edge}: ${x.error}`).join(" | ")}`;
          pageResult.errors.push(msg);
          warnings.push(msg);
        }

        for (const { story, post } of adStoriesByPage.get(page.pageId) || []) {
          addPost(post, {
            sourceKind: "ad_comment",
            adNames: story.adNames,
            campaignNames: story.campaignNames,
            adAccountIds: story.accountIds,
          });
        }

        // Dark post / bai quang cao cu co the khong con trong feed va
        // ads_read khong thay tai khoan chay quang cao. Van phai tach
        // hoi thoai gop cu theo fbPostId da luu, khong bo sot.
        const existingCommentPosts = await prisma.conversation.findMany({
          where: { channelId: `fb_${page.pageId}`, sourceKind: { in: ["comment", "ad_comment", "dark_post_comment"] }, adOrPostId: { not: null } },
          select: { id: true, adOrPostId: true, adOrPostUrl: true, adOrPostTitle: true, adOrPostThumbnail: true, sourceKind: true, adNames: true, campaignNames: true, adAccountIds: true },
        }).catch(() => []);
        for (const conv of existingCommentPosts) {
          if (!conv.adOrPostId || postMap.has(conv.adOrPostId)) continue;
          addPost(
            {
              id: conv.adOrPostId,
              message: conv.adOrPostTitle || "",
              permalink_url: conv.adOrPostUrl || undefined,
              full_picture: conv.adOrPostThumbnail || undefined,
            },
            {
              sourceKind: (conv.sourceKind || "comment") as CommentSourceMeta["sourceKind"],
              adNames: Array.isArray(conv.adNames) ? (conv.adNames as string[]) : undefined,
              campaignNames: Array.isArray(conv.campaignNames) ? (conv.campaignNames as string[]) : undefined,
              adAccountIds: Array.isArray(conv.adAccountIds) ? (conv.adAccountIds as string[]) : undefined,
            }
          );
        }

        const entries = [...postMap.values()];
        pageResult.posts = entries.length;
        pageResult.adPosts = entries.filter(({ sourceMeta }) => sourceMeta.sourceKind !== "comment").length;
        adsSummary.adPosts += pageResult.adPosts;
        const countKeys = entries.map(({ post }) => `fb_post_comment_count_${post.id}`);
        const storedCounts = countKeys.length
          ? await prisma.appConfig.findMany({ where: { key: { in: countKeys } } })
          : [];
        const storedCountByKey = new Map(storedCounts.map((r: any) => [r.key, r.value]));
        const legacyGrouped = await prisma.conversation.findMany({
          where: { id: { in: entries.map(({ post }) => `fb_comment_${post.id}`) } },
          select: { id: true },
        }).catch(() => []);
        const legacyGroupedIds = new Set(legacyGrouped.map((r: any) => r.id));

        for (const { post, sourceMeta } of entries) {
          if (!pagePostBelongsToPage(post, page.pageId)) continue;
          const total = post.comments?.summary?.total_count;
          if (typeof total === "number" && total <= 0) continue;
          const countKey = `fb_post_comment_count_${post.id}`;
          const storedValue = storedCountByKey.get(countKey);
          if (
            typeof total === "number" &&
            storedValue !== undefined &&
            Number(storedValue) === Number(total) &&
            !legacyGroupedIds.has(`fb_comment_${post.id}`)
          ) {
            if (sourceMeta.sourceKind !== "comment") {
              const conv = await prisma.conversation.findUnique({
                where: { id: `fb_comment_${post.id}` },
                select: { sourceKind: true },
              }).catch(() => null);
              if (conv && commentSourceRank(sourceMeta.sourceKind) > commentSourceRank(conv.sourceKind)) {
                await prisma.conversation.update({
                  where: { id: `fb_comment_${post.id}` },
                  data: {
                    sourceKind: sourceMeta.sourceKind,
                    ...(sourceMeta.adNames?.length ? { adNames: sourceMeta.adNames } : {}),
                    ...(sourceMeta.campaignNames?.length ? { campaignNames: sourceMeta.campaignNames } : {}),
                    ...(sourceMeta.adAccountIds?.length ? { adAccountIds: sourceMeta.adAccountIds } : {}),
                  },
                }).catch(() => {});
              }
            }
            continue;
          }
          pageResult.changedPosts++;
          let detailed: { comments: any[]; truncated: boolean; fetched: number };
          try {
            detailed = await metaClient.getAllPostCommentsDetailed(post.id, page.pageAccessToken, 500);
          } catch (err: any) {
            const msg = `Bài ${post.id}: ${sanitizeMetaError(err)}`;
            pageResult.errors.push(msg);
            console.error(`Lỗi lấy bình luận bài ${post.id}:`, sanitizeMetaError(err));
            continue;
          }
          try {
            const merged = await mergePostComments(
              prisma,
              page,
              post,
              detailed.comments,
              sourceMeta,
              !detailed.truncated
            );
            comments += merged;
            pageResult.comments += merged;
            if (sourceMeta.sourceKind !== "comment") {
              pageResult.newAdComments += merged;
              adsSummary.newComments += merged;
            }
            threads++;
            pageResult.threads++;
          } catch (err: any) {
            const msg = `Bài ${post.id}: ${sanitizeMetaError(err)}`;
            pageResult.errors.push(msg);
            console.error(`Lỗi hợp nhất bình luận bài ${post.id}:`, sanitizeMetaError(err));
            continue;
          }
          if (
            typeof total === "number" &&
            shouldSealCommentCount({
              truncated: detailed.truncated,
              fetched: detailed.fetched,
              total,
            })
          ) {
            await prisma.appConfig.upsert({
              where: { key: countKey },
              create: { key: countKey, value: String(total) },
              update: { value: String(total) },
            });
          } else if (detailed.truncated) {
            const msg = `Bài ${post.id} có quá nhiều bình luận, đã lấy ${detailed.fetched} bình luận mới nhất; lần đồng bộ sau sẽ kiểm tra tiếp.`;
            pageResult.errors.push(msg);
            warnings.push(msg);
          }
        }
        if (pageResult.errors.length > 0) {
          pageResult.error = pageResult.errors[0];
        }
      }

      // Moc fb_comments_last_synced_at chi tien khi luot nay that su
      // du: loi/cat ngan/pending chua xong thi giu moc cu de luot sau
      // thu lai, khong khoa cooldown 10 phut sau 1 luot loi.
      const pageErrorsEarly = pageResults.flatMap((x) => x.errors);
      const completeEarly =
        pageErrorsEarly.length === 0 && warnings.length === 0 && adsSummary.errors.length === 0;
      if (completeEarly) {
        await prisma.appConfig.upsert({
          where: { key: "fb_comments_last_synced_at" },
          create: { key: "fb_comments_last_synced_at", value: new Date().toISOString() },
          update: { value: new Date().toISOString() },
        });
      }
      // Feed markers are removed only for events actually ingested;
      // undiscovered/failed posts remain retryable on next manual sync.
      await saveAdsLastSyncStatus({
        configured: adsSummary.configured,
        state: adsSummary.state,
        warning: adsSummary.warning,
        accounts: adsSummary.accounts,
        adPosts: adsSummary.adPosts,
        newComments: adsSummary.newComments,
        errors: adsSummary.errors.slice(0, 20),
      });
      const pageErrors = pageResults.flatMap((x) => x.errors);
      const allErrors = [...pageErrors, ...warnings, ...adsSummary.errors];
      if (allErrors.length === 0) {
        await setSyncState(prisma, "fb_comments_last_success_at", new Date().toISOString());
        await setSyncState(prisma, "fb_comments_last_error", "");
      } else {
        syncError = [...new Set(allErrors)].slice(0, 10).join(" | ");
        await setSyncState(prisma, "fb_comments_last_error", syncError);
      }
    } catch (err: any) {
      syncError = sanitizeMetaError(err);
      await setSyncState(prisma, "fb_comments_last_error", syncError).catch(() => {});
      console.error("Lỗi syncCommentsFromMeta:", syncError);
    }
    return {
      incomplete: Boolean(syncError) || warnings.length > 0 || adsSummary.errors.length > 0,
      threads,
      comments,
      newAdComments: adsSummary.newComments,
      adPosts: adsSummary.adPosts,
      ads: adsSummary,
      pages: pageResults,
      error: syncError,
      warnings: [...new Set(warnings)],
    };
  })().finally(() => {
    inFlightCommentsSyncPromise = null;
  });
  return inFlightCommentsSyncPromise;
}

/**
 * Cap nhat trang thai Da doc / Chua doc cho mot cuoc hoi thoai
 */
export async function setConversationReadStatus(
  conversationId: string,
  isRead: boolean,
  unreadCount = 1,
  readThroughAt?: number
): Promise<{ success: boolean; conversation?: Conversation }> {
  const prisma = getPrisma();
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, lastMessageAt: true, staffReadAt: true },
  });
  if (!conv) return { success: false };
  if (!isRead) {
    const nextUnread = Math.max(unreadCount, 1);
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { unreadCount: nextUnread, staffReadAt: null },
    });
    return {
      success: true,
      conversation: { id: conversationId, unreadCount: nextUnread } as Conversation,
    };
  }
  // Moc da doc = tin moi nhat nhan vien da thay. Tin khach den sau moc
  // nay (ke ca den trong luc bam mo hoi thoai) van tinh chua doc dung so.
  const throughMs =
    typeof readThroughAt === "number" && Number.isFinite(readThroughAt) && readThroughAt > 0
      ? readThroughAt
      : conv.lastMessageAt.getTime();
  const prevStaffReadMs = conv.staffReadAt ? conv.staffReadAt.getTime() : 0;
  const staffReadMs = Math.max(prevStaffReadMs, throughMs);
  const nextUnread = await prisma.message.count({
    where: {
      conversationId,
      senderType: "CUSTOMER",
      createdAt: { gt: new Date(staffReadMs) },
    },
  });
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { unreadCount: nextUnread, staffReadAt: new Date(staffReadMs) },
  });
  return {
    success: true,
    conversation: {
      id: conversationId,
      unreadCount: nextUnread,
      staffReadAt: staffReadMs,
    } as Conversation,
  };
}

/**
 * Danh dau toan bo cac cuoc hoi thoai la Da doc
 */
export async function markAllConversationsAsRead(channelId?: string): Promise<{
  success: boolean;
  count: number;
}> {
  const prisma = getPrisma();
  const channelFilter =
    channelId && channelId !== "ALL"
      ? Prisma.sql`AND "channelId" = ${channelId}`
      : Prisma.empty;
  const count = await prisma.$executeRaw(Prisma.sql`
    UPDATE "conversations"
    SET "unreadCount" = 0,
        "staffReadAt" = GREATEST(COALESCE("staffReadAt", "lastMessageAt"), "lastMessageAt"),
        "updatedAt" = NOW()
    WHERE "unreadCount" > 0 ${channelFilter}
  `);
  return { success: true, count };
}


export async function appendSentCommentReply(opts: {
  conversationId: string;
  pageId: string;
  pageName: string;
  targetCommentId: string;
  rootCommentId?: string | null;
  resultId: string;
  text: string;
  mode: "public" | "private";
}) {
  const prisma = getPrisma();
  const now = new Date();
  const messageId = opts.mode === "public" ? opts.resultId : `private_reply_${opts.resultId}`;
  const existing = await prisma.message.findUnique({ where: { id: messageId } });
  if (!existing) {
    const seq = await nextSeq(prisma, opts.conversationId);
    await prisma.message.create({
      data: {
        id: messageId,
        conversationId: opts.conversationId,
        senderType: "AGENT",
        senderName: opts.pageName,
        senderExternalId: opts.pageId,
        commentParentId: opts.targetCommentId,
        commentRootId: opts.rootCommentId || opts.targetCommentId,
        content: opts.mode === "private" ? `[Nhắn riêng] ${opts.text}` : opts.text,
        attachments: Prisma.DbNull,
        seq,
        isPhoneDetected: false,
        detectedPhones: [],
        detectedAddress: null,
        externalMsgId: opts.mode === "public" ? opts.resultId : null,
        isRead: true,
        createdAt: now,
      },
    });
  }
  await prisma.conversation.update({
    where: { id: opts.conversationId },
    data: {
      snippet: opts.mode === "private" ? `[Nhắn riêng] ${opts.text}` : opts.text,
      lastMessageAt: now,
      unreadCount: 0,
      staffReadAt: now,
      lastAgentMessageAt: now,
      lastMessageSenderType: "AGENT",
    },
  });
  return { messageId };
}
