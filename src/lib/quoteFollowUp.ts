import { getPrisma } from "./prisma";
import { getFbWebhookConfig } from "./webhookConfig";
import { metaClient, MetaApiError } from "./metaFacebookClient";
import { appendSentFacebookMessage } from "./realConversationsStore";
import {
  invalidateThreadControl,
  markThreadControlOwned,
  sendWithThreadControlFallback,
} from "./threadControlCache";
import {
  classifyQuoteMessage,
  decideQuoteCandidate,
  isDeliveredOrderStatus,
  isOpenOrderStatus,
  isPurchaseOrderStatus,
  markDuplicateQuoteCandidates,
  paginateQuoteCandidates,
  quoteMessageDbContentFilter,
  psidSnapshotStillCurrent,
  QUOTE_FOLLOW_UP_COOLDOWN_DAYS,
  type QuoteCandidateStatus,
} from "./quoteFollowUpLogic";

/** Error whose message is safe to show to the operator. */
export class QuoteFollowUpUserError extends Error {}

export interface QuoteFollowUpFilters {
  pageId?: string;
  from?: Date | null;
  to?: Date | null;
  /** Candidate page (server-side slice); omit for the full list. */
  limit?: number;
  offset?: number;
  status?: QuoteCandidateStatus;
  query?: string;
}

export interface QuoteFollowUpCandidate {
  conversationId: string;
  customerId: string;
  customerName: string;
  pageId: string;
  pageName: string;
  quoteAt: string;
  quoteEvidence: string[];
  readAfterQuote: boolean | null;
  lastCustomerAt: string | null;
  status: QuoteCandidateStatus;
  reason: string;
  eligibleNow: boolean;
  cooldownUntil: string | null;
  // Server-only; stripped before API responses.
  recipientPsid?: string;
  phone?: string | null;
}

const MAX_AGENT_MESSAGES_SCANNED = 50000;
const MAX_CAMPAIGN_RECIPIENTS = 500;
const SEND_DELAY_MS = 1200;

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export async function getQuoteFollowUpPreview(
  filters: QuoteFollowUpFilters = {},
  now = new Date()
) {
  const prisma = getPrisma();
  const channels = await prisma.channel.findMany({
    where: {
      type: "FACEBOOK_PAGE",
      ...(filters.pageId ? { externalId: filters.pageId } : {}),
    },
    select: { id: true, externalId: true, name: true, isConnected: true },
    orderBy: { createdAt: "asc" },
  });
  const channelIds = channels.map((c) => c.id);
  if (channelIds.length === 0) {
    return {
      generatedAt: now.toISOString(),
      pages: [],
      summary: {
        totalQuoteConversations: 0,
        totalCustomers: 0,
        eligible24h: 0,
        outside24h: 0,
        cooldown: 0,
        excluded: 0,
        scannedTruncated: false,
      },
      excludedReasonCounts: {} as Record<string, number>,
      candidates: [] as QuoteFollowUpCandidate[],
      pagination: { total: 0, limit: 0, offset: 0, hasMore: false },
    };
  }

  // DB pre-filter by quote hints (superset of classifyQuoteMessage)
  // so we only scan agent messages that can possibly be quotes,
  // instead of the newest 50,000 agent messages of any kind.
  // scannedTruncated now means >50,000 hint-matching messages.
  const agentMessages = await prisma.message.findMany({
    where: {
      senderType: { in: ["AGENT", "BOT"] },
      ...quoteMessageDbContentFilter(),
      conversation: {
        channelId: { in: channelIds },
        NOT: { id: { startsWith: "fb_comment_" } },
      },
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    },
    select: { conversationId: true, content: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
    take: MAX_AGENT_MESSAGES_SCANNED + 1,
  });
  const scannedTruncated = agentMessages.length > MAX_AGENT_MESSAGES_SCANNED;
  const latestQuoteByConversation = new Map<
    string,
    { quoteAt: Date; evidence: string[] }
  >();
  for (const message of agentMessages.slice(0, MAX_AGENT_MESSAGES_SCANNED)) {
    if (latestQuoteByConversation.has(message.conversationId)) continue;
    const evidence = classifyQuoteMessage(message.content || "");
    if (evidence.isQuote) {
      latestQuoteByConversation.set(message.conversationId, {
        quoteAt: message.createdAt,
        evidence: evidence.reasons,
      });
    }
  }

  const conversationIds = [...latestQuoteByConversation.keys()];
  if (conversationIds.length === 0) {
    return {
      generatedAt: now.toISOString(),
      pages: channels.map((c) => ({ pageId: c.externalId, pageName: c.name })),
      summary: {
        totalQuoteConversations: 0,
        totalCustomers: 0,
        eligible24h: 0,
        outside24h: 0,
        cooldown: 0,
        excluded: 0,
        scannedTruncated,
      },
      excludedReasonCounts: {} as Record<string, number>,
      candidates: [] as QuoteFollowUpCandidate[],
      pagination: { total: 0, limit: 0, offset: 0, hasMore: false },
    };
  }

  const conversations = await prisma.conversation.findMany({
    where: { id: { in: conversationIds } },
    select: {
      id: true,
      lastReadAt: true,
      channel: { select: { externalId: true, name: true } },
      customer: {
        select: {
          id: true,
          name: true,
          phone: true,
          fbUserPsid: true,
          isBlacklisted: true,
        },
      },
    },
  });
  const customerIds = [...new Set(conversations.map((c) => c.customer.id))];
  const cooldownSince = new Date(
    now.getTime() - QUOTE_FOLLOW_UP_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
  );
  const [lastCustomerRows, orders, campaignRows] = await Promise.all([
    prisma.message.groupBy({
      by: ["conversationId"],
      where: {
        conversationId: { in: conversationIds },
        senderType: "CUSTOMER",
      },
      _max: { createdAt: true },
    }),
    // Aggregated per customer+status: bounded rows, no full order load.
    prisma.order.groupBy({
      by: ["customerId", "status"],
      where: { customerId: { in: customerIds } },
      _max: { createdAt: true },
    }),
    prisma.messageCampaignRecipient.findMany({
      where: {
        customerId: { in: customerIds },
        OR: [
          { status: { in: ["QUEUED", "SENDING"] } },
          { status: "SENT", sentAt: { gte: cooldownSince } },
          { status: "UNKNOWN", updatedAt: { gte: cooldownSince } },
        ],
      },
      select: {
        customerId: true,
        conversationId: true,
        status: true,
        sentAt: true,
        updatedAt: true,
      },
    }),
  ]);
  const lastCustomerByConversation = new Map(
    lastCustomerRows.map((row) => [row.conversationId, row._max.createdAt])
  );
  const ordersByCustomer = new Map<
    string,
    Array<{ status: string; latestAt: Date | null }>
  >();
  for (const order of orders) {
    const list = ordersByCustomer.get(order.customerId) || [];
    list.push({ status: order.status, latestAt: order._max.createdAt });
    ordersByCustomer.set(order.customerId, list);
  }
  const activeCampaignCustomers = new Set<string>();
  const lastCampaignByCustomer = new Map<string, Date>();
  for (const row of campaignRows) {
    if (row.status === "QUEUED" || row.status === "SENDING") {
      activeCampaignCustomers.add(row.customerId);
    } else {
      const at = row.sentAt || row.updatedAt;
      const previous = lastCampaignByCustomer.get(row.customerId);
      if (!previous || at > previous) lastCampaignByCustomer.set(row.customerId, at);
    }
  }

  const candidates: QuoteFollowUpCandidate[] = conversations.map((conversation) => {
    const quote = latestQuoteByConversation.get(conversation.id)!;
    const customerOrders = ordersByCustomer.get(conversation.customer.id) || [];
    const lastCustomerAt = lastCustomerByConversation.get(conversation.id) || null;
    const lastCampaignSentAt =
      lastCampaignByCustomer.get(conversation.customer.id) || null;
    const decision = decideQuoteCandidate(
      {
        hasPsid: Boolean(conversation.customer.fbUserPsid),
        isBlacklisted: conversation.customer.isBlacklisted,
        hasOpenOrder: customerOrders.some((o) => isOpenOrderStatus(o.status)),
        hasDeliveredOrder: customerOrders.some((o) => isDeliveredOrderStatus(o.status)),
        hasPurchaseAfterQuote: customerOrders.some(
          (o) =>
            o.latestAt !== null &&
            o.latestAt > quote.quoteAt &&
            isPurchaseOrderStatus(o.status)
        ),
        lastCustomerAt,
        lastCampaignSentAt,
        hasActiveCampaign: activeCampaignCustomers.has(conversation.customer.id),
      },
      now
    );
    return {
      conversationId: conversation.id,
      customerId: conversation.customer.id,
      customerName: conversation.customer.name || "Khách Facebook",
      pageId: conversation.channel.externalId,
      pageName: conversation.channel.name,
      quoteAt: quote.quoteAt.toISOString(),
      quoteEvidence: quote.evidence,
      readAfterQuote: conversation.lastReadAt
        ? conversation.lastReadAt >= quote.quoteAt
        : null,
      lastCustomerAt: iso(lastCustomerAt),
      status: decision.status,
      reason: decision.reason,
      eligibleNow: decision.eligibleNow,
      cooldownUntil:
        decision.status === "COOLDOWN" && lastCampaignSentAt
          ? new Date(
              lastCampaignSentAt.getTime() +
                QUOTE_FOLLOW_UP_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
            ).toISOString()
          : null,
      recipientPsid: conversation.customer.fbUserPsid || undefined,
      phone: conversation.customer.phone,
    };
  });

  // One row per customer record: prefer an eligible conversation, then
  // cooldown/outside/excluded, then the newest quote.
  const priority: Record<QuoteCandidateStatus, number> = {
    ELIGIBLE_24H: 0,
    COOLDOWN: 1,
    OUTSIDE_24H: 2,
    EXCLUDED: 3,
  };
  candidates.sort(
    (a, b) =>
      priority[a.status] - priority[b.status] ||
      new Date(b.quoteAt).getTime() - new Date(a.quoteAt).getTime()
  );
  const distinctCustomers = markDuplicateQuoteCandidates(candidates);
  candidates.sort(
    (a, b) =>
      priority[a.status] - priority[b.status] ||
      new Date(b.quoteAt).getTime() - new Date(a.quoteAt).getTime()
  );

  const excludedReasonCounts: Record<string, number> = {};
  for (const candidate of candidates) {
    if (candidate.status === "EXCLUDED") {
      excludedReasonCounts[candidate.reason] =
        (excludedReasonCounts[candidate.reason] || 0) + 1;
    }
  }

  return {
    generatedAt: now.toISOString(),
    pages: channels.map((c) => ({ pageId: c.externalId, pageName: c.name })),
    summary: {
      totalQuoteConversations: conversationIds.length,
      totalCustomers: distinctCustomers,
      eligible24h: candidates.filter((c) => c.status === "ELIGIBLE_24H").length,
      outside24h: candidates.filter((c) => c.status === "OUTSIDE_24H").length,
      cooldown: candidates.filter((c) => c.status === "COOLDOWN").length,
      excluded: candidates.filter((c) => c.status === "EXCLUDED").length,
      scannedTruncated,
    },
    excludedReasonCounts,
    ...(() => {
      const q = (filters.query || "").trim().toLowerCase();
      const filtered = candidates.filter((candidate) => {
        if (filters.status && candidate.status !== filters.status) return false;
        if (!q) return true;
        return (
          candidate.customerName.toLowerCase().includes(q) ||
          candidate.pageName.toLowerCase().includes(q) ||
          candidate.reason.toLowerCase().includes(q)
        );
      });
      const page = paginateQuoteCandidates(filtered, filters.limit, filters.offset);
      return {
        candidates: page.items,
        pagination: {
          total: page.total,
          limit: page.limit,
          offset: page.offset,
          hasMore: page.hasMore,
        },
      };
    })(),
  };
}

export function publicQuoteCandidate(candidate: QuoteFollowUpCandidate) {
  const {
    recipientPsid: _recipientPsid,
    phone: _phone,
    ...publicCandidate
  } = candidate;
  return publicCandidate;
}

export async function createQuoteFollowUpCampaign(opts: {
  message: string;
  conversationIds: string[];
  confirmRecipientCount: number;
  cooldownOverride: boolean;
  filters: QuoteFollowUpFilters;
  createdBy?: string;
}) {
  const message = opts.message.trim();
  if (!message || message.length > 1000) {
    throw new QuoteFollowUpUserError("Nội dung tin nhắn phải từ 1 đến 1.000 ký tự.");
  }
  const selectedIds = [...new Set(opts.conversationIds)].slice(0, MAX_CAMPAIGN_RECIPIENTS);
  if (selectedIds.length === 0) throw new QuoteFollowUpUserError("Chưa chọn khách nào.");
  if (opts.conversationIds.length > MAX_CAMPAIGN_RECIPIENTS) {
    throw new QuoteFollowUpUserError(`Mỗi chiến dịch tối đa ${MAX_CAMPAIGN_RECIPIENTS} khách.`);
  }

  const preview = await getQuoteFollowUpPreview(opts.filters);
  const selected = preview.candidates.filter((candidate) =>
    selectedIds.includes(candidate.conversationId)
  );
  const sendable = selected.filter(
    (candidate) =>
      candidate.status === "ELIGIBLE_24H" ||
      (opts.cooldownOverride && candidate.status === "COOLDOWN")
  );
  if (sendable.length !== selectedIds.length) {
    throw new QuoteFollowUpUserError(
      "Danh sách đã thay đổi hoặc có khách không còn đủ điều kiện. Hãy tải lại danh sách trước khi gửi."
    );
  }
  if (opts.confirmRecipientCount !== sendable.length) {
    throw new QuoteFollowUpUserError(
      `Số người nhận xác nhận không khớp. Hiện có ${sendable.length} khách đủ điều kiện trong lựa chọn.`
    );
  }

  const prisma = getPrisma();
  const campaign = await prisma.$transaction(async (tx) => {
    // Serialise campaign creation: without this, two concurrent creates
    // can both pass the "already queued" check and double-message.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('omnicrm-quote-follow-up-create'))`;
    const active = await tx.messageCampaignRecipient.findFirst({
      where: {
        customerId: { in: sendable.map((c) => c.customerId) },
        status: { in: ["QUEUED", "SENDING"] },
      },
      select: { id: true },
    });
    if (active) {
      throw new QuoteFollowUpUserError(
        "Một khách trong lựa chọn đang nằm trong hàng đợi chiến dịch khác."
      );
    }
    const created = await tx.messageCampaign.create({
      data: {
        message,
        status: "QUEUED",
        cooldownOverride: opts.cooldownOverride,
        totalRecipients: sendable.length,
        createdBy: opts.createdBy || null,
        filters: {
          pageId: opts.filters.pageId || null,
          from: iso(opts.filters.from),
          to: iso(opts.filters.to),
        },
      },
    });
    const inserted = await tx.messageCampaignRecipient.createMany({
      data: sendable.map((candidate) => ({
        campaignId: created.id,
        conversationId: candidate.conversationId,
        customerId: candidate.customerId,
        customerName: candidate.customerName,
        pageId: candidate.pageId,
        pageName: candidate.pageName,
        recipientPsid: candidate.recipientPsid || "",
        quoteAt: new Date(candidate.quoteAt),
        lastCustomerAt: candidate.lastCustomerAt
          ? new Date(candidate.lastCustomerAt)
          : null,
      })),
      skipDuplicates: true,
    });
    if (inserted.count !== sendable.length) {
      throw new QuoteFollowUpUserError(
        "Danh sách người nhận đã thay đổi. Hãy tải lại danh sách trước khi gửi."
      );
    }
    return created;
  });
  return campaign;
}

async function refreshCampaignCounts(campaignId: string) {
  const prisma = getPrisma();
  const [campaign, grouped] = await Promise.all([
    prisma.messageCampaign.findUnique({ where: { id: campaignId } }),
    prisma.messageCampaignRecipient.groupBy({
      by: ["status"],
      where: { campaignId },
      _count: { _all: true },
    }),
  ]);
  if (!campaign) return null;
  const count = (status: string) =>
    grouped.find((row) => row.status === status)?._count._all || 0;
  const queued = count("QUEUED");
  const sending = count("SENDING");
  const stopped = Boolean(campaign.stopRequestedAt);
  const status = stopped
    ? "STOPPED"
    : queued + sending > 0
      ? campaign.startedAt
        ? "RUNNING"
        : "QUEUED"
      : "COMPLETED";
  return prisma.messageCampaign.update({
    where: { id: campaignId },
    data: {
      status,
      sentCount: count("SENT"),
      failedCount: count("FAILED"),
      skippedCount: count("SKIPPED") + count("STOPPED"),
      unknownCount: count("UNKNOWN"),
      finishedAt:
        status === "COMPLETED" || status === "STOPPED"
          ? campaign.finishedAt || new Date()
          : null,
    },
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function metaErrorDetails(error: unknown): { code: string; message: string; unknown: boolean } {
  if (error instanceof MetaApiError) {
    const code = [error.metaCode, error.metaSubcode].filter(Boolean).join("/");
    let message = error.message || "Meta từ chối gửi tin nhắn.";
    if (error.metaSubcode === 2018300) {
      message = "Một ứng dụng khác đang kiểm soát đoạn chat; cần đặt Omni CRM làm ứng dụng mặc định trong Conversation Routing.";
    } else if (
      error.metaCode === 10 &&
      [2018278, 2534022, 2018065].includes(error.metaSubcode || 0)
    ) {
      message = "Meta báo khách đã ngoài cửa sổ 24 giờ.";
    } else if (error.metaCode === 200 || error.metaCode === 230) {
      message = "Meta chưa cho gửi cho khách thường: pages_messaging có thể chưa được duyệt hoặc ứng dụng chưa Live.";
    } else if (error.metaCode === 190) {
      message = "Token của Trang đã hết hạn hoặc bị thu hồi.";
    }
    return { code: code || "META_ERROR", message, unknown: false };
  }
  return {
    code: "UNKNOWN_RESULT",
    message: "Không rõ Meta đã nhận tin hay chưa; hệ thống không tự gửi lại để tránh trùng.",
    unknown: true,
  };
}

async function recheckRecipient(recipient: {
  id: string;
  campaignId: string;
  conversationId: string;
  customerId: string;
  recipientPsid: string;
  quoteAt: Date;
}, cooldownOverride: boolean): Promise<string | null> {
  const prisma = getPrisma();
  const now = new Date();
  const [conversation, orders, lastCustomer, otherCampaign] = await Promise.all([
    prisma.conversation.findUnique({
      where: { id: recipient.conversationId },
      select: {
        customer: { select: { fbUserPsid: true, isBlacklisted: true } },
      },
    }),
    prisma.order.groupBy({
      by: ["status"],
      where: { customerId: recipient.customerId },
      _max: { createdAt: true },
    }),
    prisma.message.findFirst({
      where: { conversationId: recipient.conversationId, senderType: "CUSTOMER" },
      select: { createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.messageCampaignRecipient.findFirst({
      where: {
        customerId: recipient.customerId,
        campaignId: { not: recipient.campaignId },
        OR: [
          { status: { in: ["QUEUED", "SENDING"] } },
          {
            status: "SENT",
            sentAt: {
              gte: new Date(
                now.getTime() - QUOTE_FOLLOW_UP_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
              ),
            },
          },
          {
            status: "UNKNOWN",
            updatedAt: {
              gte: new Date(
                now.getTime() - QUOTE_FOLLOW_UP_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
              ),
            },
          },
        ],
      },
      select: { status: true },
    }),
  ]);
  if (!conversation?.customer.fbUserPsid) return "Không còn PSID Messenger để gửi";
  if (!psidSnapshotStillCurrent(recipient.recipientPsid, conversation.customer.fbUserPsid)) {
    return "PSID của khách đã thay đổi sau khi tạo chiến dịch; bỏ qua để tránh gửi nhầm người";
  }
  if (conversation.customer.isBlacklisted) return "Khách đang bị chặn/đánh dấu xấu";
  if (
    orders.some(
      (o) =>
        o._max.createdAt !== null &&
        o._max.createdAt > recipient.quoteAt &&
        isPurchaseOrderStatus(o.status)
    )
  ) {
    return "Đã có đơn mua sau lần báo giá gần nhất";
  }
  if (orders.some((o) => isOpenOrderStatus(o.status))) return "Đang có đơn mở";
  if (orders.some((o) => isDeliveredOrderStatus(o.status))) {
    return "Đã từng có đơn giao thành công/đã thu tiền";
  }
  if (!lastCustomer || now.getTime() - lastCustomer.createdAt.getTime() > 24 * 60 * 60 * 1000) {
    return "Tin cuối của khách đã quá 24 giờ";
  }
  if (otherCampaign?.status === "QUEUED" || otherCampaign?.status === "SENDING") {
    return "Đang nằm trong hàng đợi một chiến dịch khác";
  }
  if (otherCampaign && !cooldownOverride) {
    return `Đã gửi chăm sóc báo giá trong ${QUOTE_FOLLOW_UP_COOLDOWN_DAYS} ngày gần đây`;
  }
  return null;
}

export async function processQuoteFollowUpCampaign(campaignId: string, batchSize = 5) {
  const prisma = getPrisma();
  const campaign = await prisma.messageCampaign.findUnique({ where: { id: campaignId } });
  if (!campaign) throw new QuoteFollowUpUserError("Không tìm thấy chiến dịch.");
  if (campaign.stopRequestedAt) return refreshCampaignCounts(campaignId);

  // A process that died after claiming a recipient may or may not have
  // reached Meta. Mark it UNKNOWN and never retry it automatically.
  await prisma.messageCampaignRecipient.updateMany({
    where: {
      campaignId,
      status: "SENDING",
      updatedAt: { lt: new Date(Date.now() - 10 * 60 * 1000) },
    },
    data: {
      status: "UNKNOWN",
      errorCode: "UNKNOWN_RESULT",
      errorMessage: "Quá trình gửi bị gián đoạn; không rõ Meta đã nhận tin hay chưa.",
    },
  });
  await prisma.messageCampaign.update({
    where: { id: campaignId },
    data: { status: "RUNNING", startedAt: campaign.startedAt || new Date(), finishedAt: null },
  });

  const config = await getFbWebhookConfig();
  const limit = Math.max(1, Math.min(10, batchSize));
  for (let i = 0; i < limit; i++) {
    const currentCampaign = await prisma.messageCampaign.findUnique({
      where: { id: campaignId },
      select: { stopRequestedAt: true },
    });
    if (currentCampaign?.stopRequestedAt) break;
    const recipient = await prisma.messageCampaignRecipient.findFirst({
      where: { campaignId, status: "QUEUED" },
      orderBy: { createdAt: "asc" },
    });
    if (!recipient) break;
    const claimed = await prisma.messageCampaignRecipient.updateMany({
      where: { id: recipient.id, status: "QUEUED" },
      data: { status: "SENDING", attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;

    // Stop may have landed after the claim; honour it before sending.
    const stopCheck = await prisma.messageCampaign.findUnique({
      where: { id: campaignId },
      select: { stopRequestedAt: true },
    });
    if (stopCheck?.stopRequestedAt) {
      await prisma.messageCampaignRecipient.update({
        where: { id: recipient.id },
        data: {
          status: "STOPPED",
          errorCode: "STOPPED_BY_USER",
          errorMessage: "Đã dừng trước khi gửi.",
        },
      });
      break;
    }

    const skipReason = await recheckRecipient(recipient, campaign.cooldownOverride);
    if (skipReason) {
      await prisma.messageCampaignRecipient.update({
        where: { id: recipient.id },
        data: { status: "SKIPPED", errorCode: "NOT_ELIGIBLE", errorMessage: skipReason },
      });
      continue;
    }

    const page = (config.connectedPages || []).find((p) => p.pageId === recipient.pageId);
    const token =
      page?.pageAccessToken ||
      (config.pageId === recipient.pageId ? config.pageAccessToken : "") ||
      "";
    if (!token || !recipient.recipientPsid) {
      await prisma.messageCampaignRecipient.update({
        where: { id: recipient.id },
        data: {
          status: "FAILED",
          errorCode: "PAGE_TOKEN_MISSING",
          errorMessage: "Không tìm thấy Page Access Token của Trang.",
        },
      });
      continue;
    }

    try {
      const result = await sendWithThreadControlFallback({
        send: () => metaClient.sendMessage(token, recipient.recipientPsid, campaign.message),
        takeThreadControl: () =>
          metaClient.takeThreadControl(recipient.pageId, token, recipient.recipientPsid),
        markOwned: () => markThreadControlOwned(recipient.pageId, recipient.recipientPsid),
        invalidate: () => invalidateThreadControl(recipient.pageId, recipient.recipientPsid),
      });
      await prisma.messageCampaignRecipient.update({
        where: { id: recipient.id },
        data: {
          status: "SENT",
          metaMessageId: result.message_id || null,
          sentAt: new Date(),
          errorCode: null,
          errorMessage: null,
        },
      });
      if (result.message_id) {
        await appendSentFacebookMessage({
          pageId: recipient.pageId,
          pageName: recipient.pageName,
          recipientPsid: recipient.recipientPsid,
          messageId: result.message_id,
          text: campaign.message,
        }).catch(() => {});
      }
    } catch (error) {
      const details = metaErrorDetails(error);
      await prisma.messageCampaignRecipient.update({
        where: { id: recipient.id },
        data: {
          status: details.unknown ? "UNKNOWN" : "FAILED",
          errorCode: details.code,
          errorMessage: details.message,
        },
      });
    }
    if (i < limit - 1) await sleep(SEND_DELAY_MS);
  }
  return refreshCampaignCounts(campaignId);
}

export async function stopQuoteFollowUpCampaign(campaignId: string) {
  const prisma = getPrisma();
  await prisma.$transaction([
    prisma.messageCampaign.update({
      where: { id: campaignId },
      data: { status: "STOPPED", stopRequestedAt: new Date(), finishedAt: new Date() },
    }),
    prisma.messageCampaignRecipient.updateMany({
      where: { campaignId, status: "QUEUED" },
      data: {
        status: "STOPPED",
        errorCode: "STOPPED_BY_USER",
        errorMessage: "Đã dừng trước khi gửi.",
      },
    }),
  ]);
  return refreshCampaignCounts(campaignId);
}

export async function resumeQuoteFollowUpCampaign(campaignId: string) {
  const prisma = getPrisma();
  await prisma.$transaction([
    prisma.messageCampaign.update({
      where: { id: campaignId },
      data: { status: "QUEUED", stopRequestedAt: null, finishedAt: null },
    }),
    prisma.messageCampaignRecipient.updateMany({
      where: { campaignId, status: "STOPPED" },
      data: { status: "QUEUED", errorCode: null, errorMessage: null },
    }),
  ]);
  return refreshCampaignCounts(campaignId);
}

export async function listQuoteFollowUpCampaigns(limit = 20) {
  const prisma = getPrisma();
  return prisma.messageCampaign.findMany({
    where: { type: "QUOTE_FOLLOW_UP" },
    orderBy: { createdAt: "desc" },
    take: Math.max(1, Math.min(50, limit)),
  });
}

export async function getQuoteFollowUpCampaign(campaignId: string) {
  const prisma = getPrisma();
  const campaign = await prisma.messageCampaign.findUnique({
    where: { id: campaignId },
    include: {
      recipients: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          conversationId: true,
          customerName: true,
          pageName: true,
          status: true,
          quoteAt: true,
          lastCustomerAt: true,
          attempts: true,
          errorCode: true,
          errorMessage: true,
          sentAt: true,
          updatedAt: true,
        },
      },
    },
  });
  return campaign;
}
