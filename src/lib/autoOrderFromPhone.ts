/**
 * Tu tao don khi khach gui SDT trong doan chat (ban don gian).
 *
 * Luong: tin KHACH moi that su (qua poll Graph / webhook / Zalo) co chua
 * SDT di dong VN -> tu tao 1 don trang thai NEW, chi co ten khach + SDT.
 * Khong dien dia chi, khong dien san pham, khong day DVVC — sale lam tay.
 *
 * Chong tao trung (2 lop):
 *  1. Chi xu ly tin MOI: messageCreatedAt phai trong vong
 *     AUTO_ORDER_RECENT_WINDOW_MS (48 gio) truoc luc xu ly. Tin dong bo /
 *     backfill lich su cu hon 48 gio bi chan ngay — neu khong, dot
 *     backfill 5 ngay sap toi se sinh hang loat don tu tin cu.
 *     (Tin trong 48 gio ma xu ly tre — do dong bo loi, pool het, cold
 *     start — van duoc tao don; luoi an toan quet lai o cuoi file se
 *     bat not neu hook bo sot.)
 *  2. Chi tao khi khach CHUA co don dang mo va tin SDT nay chua tung
 *     sinh don. Don da dong (CANCELLED / RETURNED / DELIVERED) duoc tao
 *     lai chi khi khach gui SDT trong mot tin MOI sau don cu; quet lai
 *     tin cu da tao don roi thi khong duoc sinh them don NEW trong
 *     (vu Pham Hang 08/12: don giao xong, reconcile tao lai don trong).
 *     Kiem tra theo ca customerId va theo SDT (da chuan hoa) de khach
 *     nhan tu 2 Trang/kênh khac nhau cung khong bi tao 2 don.
 *
 * Ham nay KHONG bao gio nem loi ra ngoai (tra ve { created: false }) de
 * luong luu tin nhan (poll/sync/webhook) khong bao gio hong vi tu tao don.
 */
import { getPrisma } from "./prisma";
import { extractPhonesFromText, normalizeVietnamesePhone } from "./vietnameseAddressParser";
import { duplicateOrderWhere } from "./orderApi";
import { nextOrderCodeTx } from "./orderCode";
import { detectRepeatOrderIntent } from "./repeatOrderIntent";

/** Tin gui truoc thoi diem nay thi khong tu tao don (chan backfill/lich su cu hon 48 gio). */
export const AUTO_ORDER_RECENT_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Quet lai toi da 1 lan moi khoang nay (duong poll nen goi lien tuc). */
export const RECONCILE_INTERVAL_MS = 15 * 60 * 1000;

/** Moc lan quet lai gan nhat (luu AppConfig). */
export const RECONCILE_LAST_RUN_KEY = "auto_order_reconcile_last_run_at";

/** Trang thai don coi la DA DONG — khach co don nay roi van duoc tao don moi. */
export const AUTO_ORDER_CLOSED_STATUSES = ["CANCELLED", "RETURNED", "DELIVERED"] as const;

export interface AutoOrderInput {
  customerId: string;
  customerName: string;
  /** SDT tho (vd lay tu extractPhonesFromText) — ham se tu chuan hoa. */
  phoneRaw: string;
  conversationId: string;
  /** Kênh chi dinh (vd "zalo-personal"); Facebook co the de trong. */
  channelId?: string;
  /** Facebook: id Trang (de suy kênh fb_<pageId>). */
  pageId?: string;
  pageName?: string;
  /** Thoi gian gui that cua tin (tu Meta/Zalo), dung de chan tin cu. */
  messageCreatedAt: Date | number;
  source: "facebook" | "zalo";
  /** Nguon he thong de truy vet; khong ghi vao ghi chu noi bo. */
  creationSource?: string;
  /**
   * @deprecated Thieu SDT thi KHONG tao don (don trong khong lien he duoc
   * la don gia). Truong nay bi bo qua; caller phai truyen SDT ho so/don
   * da giao truoc do qua phoneRaw.
   */
  allowMissingPhone?: boolean;
  /** Internal detector audit trail, stored in AppConfig (not customer-visible). */
  creationReason?: string;
}

export interface AutoOrderResult {
  created: boolean;
  orderId?: string;
  orderCode?: string;
  phone?: string;
  /** Ly do khi khong tao: old-message | invalid-phone | has-open-order | phone-message-already-handled | phone-message-already-shipped | no-channel | no-warehouse | invalid-time | error */
  reason?: string;
  existingOrderCode?: string;
}

export async function maybeCreateOrderFromPhone(
  input: AutoOrderInput
): Promise<AutoOrderResult> {
  try {
    // 1. Chi tin moi that (trong 48 gio) moi duoc tao don.
    const now = Date.now();
    const msgMs = new Date(input.messageCreatedAt).getTime();
    if (Number.isNaN(msgMs)) return { created: false, reason: "invalid-time" };
    if (now - msgMs > AUTO_ORDER_RECENT_WINDOW_MS) {
      return { created: false, reason: "old-message" };
    }

    // Khach dai dien cua nhom/bai viet khong phai mot nguoi mua: SDT cua
    // thanh vien/nguoi binh luan khong duoc gan vao khach dai dien nay.
    if (
      input.customerId.startsWith("zalo_group_cust_") ||
      input.customerId.startsWith("fb_post_")
    ) {
      return { created: false, reason: "representative-customer" };
    }
    const phone = normalizeVietnamesePhone(input.phoneRaw) || "";
    if (!phone) {
      return { created: false, reason: "invalid-phone" };
    }

    const prisma = getPrisma();
    const customerName = (input.customerName || "").trim() || "Khách Facebook";
    const orderCreatedAt = new Date(Math.min(msgMs, now));

    // Khoa theo SDT + khoa ma don trong cung transaction: sync, webhook
    // va reconcile chay dong thoi khong the cung thay "chua co don" roi
    // tao 2 don/trung ma. Day la lop chong trung phia server, khong phu
    // thuoc frontend hay thu tu chay cua cac tac vu nen.
    const txResult = await prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`omnicrm:auto-order:${phone || input.customerId}`}))`;

      // Chi doc ung vien trung theo customerId/SDT bang WHERE (truoc
      // day doc toan bo don dang mo roi loc trong bo nho). Doi chieu
      // lai bang SDT chuan hoa o duoi de loai ung vien endsWith gia.
      const dupWhere = duplicateOrderWhere(input.customerId, phone);
      const candidateOrders = dupWhere
        ? await tx.order.findMany({
            where: dupWhere,
            select: {
              id: true,
              code: true,
              status: true,
              customerId: true,
              customerPhone: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          })
        : [];
      const sameCustomerOrders = candidateOrders.filter(
        (o: any) =>
          o.customerId === input.customerId ||
          Boolean(phone && o.customerPhone && normalizeVietnamesePhone(o.customerPhone) === phone)
      );
      const openClash = sameCustomerOrders.find(
        (o: any) => !AUTO_ORDER_CLOSED_STATUSES.includes(o.status)
      );
      if (openClash) {
        return {
          created: false,
          reason: "has-open-order",
          existingOrderCode: openClash.code,
        } as AutoOrderResult;
      }

      // Tin SDT nay da tung sinh don (ke ca don da giao/huy/hoan) thi
      // reconcile khong duoc tao lai don trong. Chi tin SDT moi gui SAU
      // don cu moi la nhu cau mua lai va duoc tao don moi. Dung sai 5
      // phut cho lech dong ho/gio don tu tao bang gio tin nhan.
      const handledClash = sameCustomerOrders.find(
        (o: any) => new Date(o.createdAt).getTime() >= msgMs - 5 * 60 * 1000
      );
      if (handledClash) {
        return {
          created: false,
          reason: "phone-message-already-handled",
          existingOrderCode: handledClash.code,
        } as AutoOrderResult;
      }

      // Don goc co the da bi xoa khoi DB nhung the SPX trong hoi thoai
      // van con. Neu da co moc van chuyen sau tin SDT thi tin nay chac
      // chan da duoc xu ly/gui hang, khong sinh lai don NEW.
      if (input.conversationId) {
        const shippedEvent = await tx.message.findFirst({
          where: {
            conversationId: input.conversationId,
            senderType: "SYSTEM",
            id: { startsWith: "spx_event_" },
            createdAt: { gte: new Date(msgMs - 5 * 60 * 1000) },
          },
          select: { id: true },
        });
        if (shippedEvent) {
          return {
            created: false,
            reason: "phone-message-already-shipped",
          } as AutoOrderResult;
        }
      }

      let channelRow = null as any;
      const requestedChannelId =
        input.channelId || (input.pageId ? `fb_${input.pageId}` : "");
      if (requestedChannelId) {
        channelRow = await tx.channel.findUnique({ where: { id: requestedChannelId } });
        if (channelRow && !channelRow.isConnected) channelRow = null;
      }
      if (!channelRow && requestedChannelId) {
        // Kenh/Trang chi dinh da go ket noi (isConnected=false) hoac khong
        // ton tai: khong duoc gan don sang mot Trang khac dang ket noi.
        return { created: false, reason: "no-channel" } as AutoOrderResult;
      }
      if (!channelRow) {
        if (input.source === "zalo") {
          channelRow = await tx.channel.findFirst({
            where: { type: "ZALO_PERSONAL", isConnected: true },
            orderBy: { createdAt: "asc" },
          });
        } else {
          channelRow = await tx.channel.findFirst({
            where: { type: "FACEBOOK_PAGE", isConnected: true },
            orderBy: [{ isCombined: "desc" }, { createdAt: "asc" }],
          });
        }
      }
      if (!channelRow) return { created: false, reason: "no-channel" } as AutoOrderResult;

      let warehouse = await tx.warehouse.findFirst({ where: { isDefault: true } });
      if (!warehouse) warehouse = await tx.warehouse.findFirst();
      if (!warehouse) return { created: false, reason: "no-warehouse" } as AutoOrderResult;

      await tx.customer.upsert({
        where: { id: input.customerId },
        create: {
          id: input.customerId,
          name: customerName,
          phone: phone || null,
          carrier: "Khác",
          avatar: "",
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

      const orderCode = await nextOrderCodeTx(tx);
      const created = await tx.order.create({
        data: {
          id: `order_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          code: orderCode,
          createdAt: orderCreatedAt,
          customerId: input.customerId,
          channelId: channelRow.id,
          warehouseId: warehouse.id,
          assignedSaleName: "Sale Trực Tuyến",
          status: "NEW",
          paymentMethod: "COD",
          isFreeShipping: false,
          isPaid: false,
          subtotal: 0,
          shippingFee: 0,
          discount: 0,
          totalAmount: 0,
          codAmount: 0,
          customerName,
          customerPhone: phone,
          shippingProvince: "",
          shippingDistrict: "",
          shippingWard: "",
          shippingAddress: "",
          fullAddress: "",
          internalNote: null,
          creationSource: input.creationSource || "auto_phone_chat",
          printNote: null,
          carrierProvider: null,
          tags: [],
          pageId: input.pageId || null,
          pageName:
            input.pageName || (input.source === "zalo" ? "Zalo cá nhân" : "Fanpage Facebook"),
          customerAddress: null,
        },
      });
      if (input.conversationId) {
        await tx.conversation.updateMany({
          where: { id: input.conversationId },
          data: { hasOrder: true },
        });
      }
      if (input.creationReason) {
        await tx.appConfig.upsert({
          where: { key: `auto_order_intent_${created.id}` },
          update: { value: input.creationReason },
          create: { key: `auto_order_intent_${created.id}`, value: input.creationReason },
        });
      }
      return {
        created: true,
        orderId: created.id,
        orderCode,
        phone,
      } as AutoOrderResult;
    }, { maxWait: 15000, timeout: 60000 });

    if (txResult.created) {
      console.log(
        `[auto-order] da tao don ${txResult.orderCode} cho khach ${input.customerId} tu ${input.source}`
      );
    }
    return txResult;
  } catch (err) {
    console.error("[auto-order] loi:", err);
    return { created: false, reason: "error" };
  }
}

/**
 * Tim hoac tao khach hang theo SDT — dung cho binh luan.
 *
 * Nguoi binh luan khong co danh tinh (Meta khong tra `from` voi token
 * hien tai), 1 hoi thoai binh luan dung chung khach la bai viet
 * (fb_post_<postId>). Neu dung customerId cua bai viet thi chong trung
 * theo customerId se chan het nguoi binh luan thu 2 tro di tren cung
 * bai. Nen moi SDT co khach rieng: tim khach da co SDT nay (uu tien id
 * fb_phone_<sdt>, roi khach that co phone khop — BO QUA khach bai viet
 * fb_post_* vi phone cua bai viet la SDT cua nguoi binh luan dau tien),
 * khong co thi tao moi id fb_phone_<sdt>, ten "Khách bình luận".
 * Hook tu chan trung theo SDT (da chuan hoa) nen khach nhan ca tren
 * Messenger lan binh luan cung chi co 1 don mo.
 */
export async function resolvePhoneCustomer(
  phoneRaw: string
): Promise<{ customerId: string; customerName: string } | null> {
  const phone = normalizeVietnamesePhone(phoneRaw);
  if (!phone) return null;
  const prisma = getPrisma();
  const byId = await prisma.customer.findUnique({
    where: { id: `fb_phone_${phone}` },
    select: { id: true, name: true },
  });
  if (byId) return { customerId: byId.id, customerName: byId.name };
  const byPhone = await prisma.customer.findMany({
    where: { phone },
    select: { id: true, name: true },
    take: 5,
  });
  const real = byPhone.find((c) => !c.id.startsWith("fb_post_"));
  if (real) return { customerId: real.id, customerName: real.name };
  const cust = await prisma.customer.upsert({
    where: { id: `fb_phone_${phone}` },
    create: {
      id: `fb_phone_${phone}`,
      name: "Khách bình luận",
      phone,
      carrier: "Khác",
    },
    update: {},
    select: { id: true, name: true },
  });
  return { customerId: cust.id, customerName: cust.name };
}


/**
 * Luoi an toan — QUET LAI tin khach chua duoc tu tao don.
 *
 * Hook thoi gian thuc (maybeCreateOrderFromPhone) chi chay khi tin moi
 * duoc dong bo ve kho. Neu dong bo tre (loi P2002, het pool P2024, cold
 * start serverless, hoi thoai roi khoi top-5 poll) thi tin co the khong
 * bao gio di qua hook — khach gui SDT ma khong co don (vu Co Bay 04/12,
 * Toan Tran Duc 05/12). Ham nay quet lai DB, tim tin KHACH trong 48 gio
 * qua co chua SDT ma khach chua co don mo, roi tao don bu Y HET nhu
 * hook (NEW, chi ten + SDT, khong san pham/dia chi/day DVVC).
 *
 * IDEMPOTENT: chay lai bao nhieu lan cung khong tao trung — moi khach
 * chi thu 1 lan moi luot quet, va hook tu chan neu khach da co don mo
 * (kiem tra theo ca customerId va SDT). Khong tao don cho tin cu hon
 * 48 gio. Binh luan (fb_comment_*) DUOC tao don dung khach cua hoi thoai da tach.
 *
 * Ham KHONG bao gio nem loi ra ngoai (tra ve ket qua rong khi loi) de
 * duong goi (poll/cron) khong bao gio hong vi quet lai.
 */
export interface ReconcileResult {
  scanned: number;
  candidates: number;
  created: number;
  skipped: number;
  createdOrders: { orderCode: string; customerId: string }[];
  repeatCandidates?: number;
  repeatCreated?: number;
  scannedTruncated?: boolean;
}

export async function reconcileMissingAutoOrders(): Promise<ReconcileResult> {
  const result: ReconcileResult = {
    scanned: 0,
    candidates: 0,
    created: 0,
    skipped: 0,
    createdOrders: [],
  };
  try {
    const prisma = getPrisma();
    const since = new Date(Date.now() - AUTO_ORDER_RECENT_WINDOW_MS);

    // 1. Tin KHACH trong 48 gio qua (cu nhat truoc — tin SDT dau tien
    // cua moi khach se la tin tao don, giong hanh vi hook). Phan trang
    // theo (createdAt,id) thay vi take 1000 co dinh: qua 1000 tin thi
    // ban cu bo sot toan bo tin moi nhat o cuoi cua so.
    type ReconcileRow = { id: string; conversationId: string; content: string; createdAt: Date };
    const rows: ReconcileRow[] = [];
    let cursor: { createdAt: Date; id: string } | null = null;
    while (rows.length < 10000) {
      const batch: ReconcileRow[] = await prisma.message.findMany({
        where: {
          senderType: "CUSTOMER",
          createdAt: { gte: since },
          ...(cursor
            ? {
                OR: [
                  { createdAt: { gt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { gt: cursor.id } },
                ],
              }
            : {}),
        },
        select: { id: true, conversationId: true, content: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 1000,
      });
      if (batch.length === 0) break;
      rows.push(...batch);
      const last: ReconcileRow = batch[batch.length - 1];
      cursor = { createdAt: last.createdAt, id: last.id };
      if (batch.length < 1000) break;
    }
    result.scanned = rows.length;
    result.scannedTruncated = rows.length >= 10000;
    if (result.scannedTruncated) {
      console.error("[sync-health] STALE reconcile cham tran 10000 tin/48h");
    }
    if (rows.length === 0) return result;

    // 2. Hoi thoai -> khach + kenh; khach -> ten; kenh -> loai (Facebook/Zalo).
    const convIds = [...new Set(rows.map((r) => r.conversationId))];
    const convs = await prisma.conversation.findMany({
      where: { id: { in: convIds } },
      select: { id: true, customerId: true, channelId: true },
    });
    const convMap = new Map(convs.map((c) => [c.id, c]));
    const custIds = [...new Set(convs.map((c) => c.customerId))];
    const custs = await prisma.customer.findMany({
      where: { id: { in: custIds } },
      select: { id: true, name: true, phone: true },
    });
    const custMap = new Map(custs.map((c) => [c.id, c]));
    const chanIds = [...new Set(convs.map((c) => c.channelId))];
    const chans = await prisma.channel.findMany({
      where: { id: { in: chanIds } },
      select: { id: true, type: true },
    });
    const chanMap = new Map(chans.map((c) => [c.id, c]));
    const agentRows = await prisma.message.findMany({
      where: { conversationId: { in: convIds }, senderType: "AGENT", createdAt: { gte: since } },
      select: { id: true, conversationId: true, content: true, createdAt: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 5000,
    });
    // Chi don DA GIAO moi ha nguong khach cu: khach chi co don huy/hoan
    // chua tung mua thanh cong, ha nguong cho ho la tao don sai. Cung lay
    // SDT tu don da giao gan nhat lam du phong khi ho so thieu SDT.
    const deliveredOrders = await prisma.order.findMany({
      where: { customerId: { in: custIds }, status: "DELIVERED" },
      select: { customerId: true, customerPhone: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    const returningCustomerIds = new Set(deliveredOrders.map((o: any) => o.customerId));
    const deliveredPhoneByCustomer = new Map<string, string>();
    for (const o of deliveredOrders as any[]) {
      if (!deliveredPhoneByCustomer.has(o.customerId) && o.customerPhone) {
        deliveredPhoneByCustomer.set(o.customerId, o.customerPhone);
      }
    }

    // 3a. Khach cu dat lai nhung khong gui lai SDT: chi tao don cho
    // khi tin dat hang ro rang kem xac nhan dia chi/so cu hoac tu
    // "dat them/lay lai". Don tao ra van NEW trong (ten + SDT ho so
    // neu co), khong tu dien san pham/dia chi va khong day DVVC.
    // maybeCreateOrderFromPhone chan don mo va don da sinh tu cung
    // luot dat, nen manual sync chay lap khong tao trung.
    result.repeatCandidates = 0;
    result.repeatCreated = 0;
    const rowsByConversation = new Map<string, any[]>();
    for (const row of rows) {
      const list = rowsByConversation.get(row.conversationId) || [];
      list.push({ ...row, senderType: "CUSTOMER" });
      rowsByConversation.set(row.conversationId, list);
    }
    for (const row of agentRows) {
      const list = rowsByConversation.get(row.conversationId) || [];
      list.push({ ...row, senderType: "AGENT" });
      rowsByConversation.set(row.conversationId, list);
    }
    for (const [conversationId, convRows] of rowsByConversation) {
      if (conversationId.startsWith("fb_comment_")) continue;
      // Nhom Zalo: tin cua thanh vien khong tao don cho khach dai dien nhom.
      if (conversationId.startsWith("zalo_group_")) continue;
      const conv = convMap.get(conversationId);
      if (!conv) continue;
      const intent = detectRepeatOrderIntent(convRows, {
        isReturningCustomer: returningCustomerIds.has(conv.customerId),
      });
      if (!intent) continue;
      const customer = custMap.get(conv.customerId);
      const chan = chanMap.get(conv.channelId);
      const isZalo = chan?.type === "ZALO_PERSONAL";
      result.repeatCandidates++;
      result.candidates++;
      const repeatPhone =
        customer?.phone || deliveredPhoneByCustomer.get(conv.customerId) || "";
      if (!normalizeVietnamesePhone(repeatPhone)) {
        result.skipped++;
        continue;
      }
      const autoRes = await maybeCreateOrderFromPhone({
        customerId: conv.customerId,
        customerName: customer?.name || "",
        phoneRaw: repeatPhone,
        conversationId,
        channelId: conv.channelId,
        pageId:
          !isZalo && conv.channelId.startsWith("fb_")
            ? conv.channelId.slice(3)
            : undefined,
        messageCreatedAt: intent.messageCreatedAt,
        source: isZalo ? "zalo" : "facebook",
        creationSource: "auto_repeat_order_chat",
        creationReason: JSON.stringify({ score: intent.score, threshold: intent.threshold, reasons: intent.reasons, messageId: intent.messageId, confirmationMessageId: intent.confirmationMessageId }),
      });
      if (autoRes.created && autoRes.orderCode) {
        result.created++;
        result.repeatCreated++;
        result.createdOrders.push({ orderCode: autoRes.orderCode, customerId: conv.customerId });
      } else {
        result.skipped++;
      }
    }

    // 3. Duyet tin, moi khach chi thu 1 lan / luot quet. Binh luan
    //    chong trung theo SDT de cung mot khach khong sinh nhieu don.
    const handled = new Set<string>();
    for (const row of rows) {
      if (!row.content) continue;
      if (row.conversationId.startsWith("zalo_group_")) continue;
      const conv = convMap.get(row.conversationId);
      if (!conv) continue;
      const phones = extractPhonesFromText(row.content);
      if (phones.length === 0) continue;
      const phone = normalizeVietnamesePhone(phones[0]);
      if (!phone) continue;
      const isComment = row.conversationId.startsWith("fb_comment_");
      const dedupKey = isComment ? `phone:${phone}` : `cust:${conv.customerId}`;
      if (handled.has(dedupKey)) continue;

      // Binh luan da tach theo tung khach: don gan dung khach cua hoi
      // thoai. Chi du lieu cu con khach dai dien bai viet moi tra theo SDT.
      let targetCustomerId = conv.customerId;
      let targetCustomerName = custMap.get(conv.customerId)?.name || "";
      let creationSource: string | undefined;
      if (isComment) {
        creationSource = "auto_phone_comment";
        if (conv.customerId.startsWith("fb_post_")) {
          const resolved = await resolvePhoneCustomer(phones[0]);
          if (!resolved) {
            result.skipped++;
            continue;
          }
          targetCustomerId = resolved.customerId;
          targetCustomerName = resolved.customerName;
        }
      }
      result.candidates++;

      const chan = chanMap.get(conv.channelId);
      const isZalo = chan?.type === "ZALO_PERSONAL";
      const autoRes = await maybeCreateOrderFromPhone({
        customerId: targetCustomerId,
        customerName: targetCustomerName,
        phoneRaw: phones[0],
        conversationId: row.conversationId,
        channelId: conv.channelId,
        pageId:
          !isZalo && conv.channelId.startsWith("fb_")
            ? conv.channelId.slice(3)
            : undefined,
        messageCreatedAt: row.createdAt,
        source: isZalo ? "zalo" : "facebook",
        creationSource,
      });
      if (autoRes.created && autoRes.orderCode) {
        handled.add(dedupKey);
        result.created++;
        result.createdOrders.push({ orderCode: autoRes.orderCode, customerId: targetCustomerId });
        console.log(
          `[auto-order] quet lai: da tao don ${autoRes.orderCode} cho khach ${conv.customerId} (tin gui luc ${row.createdAt.toISOString()})`
        );
      } else {
        // Don mo chan moi tin sau; tin cu da xu ly thi van xet tin SDT
        // moi hon trong cung cua so (khach cu gui lai sau don da dong).
        if (autoRes.reason === "has-open-order") handled.add(dedupKey);
        result.skipped++;
      }
    }

    console.log(
      `[auto-order] quet lai xong: quet ${result.scanned} tin, ${result.candidates} khach co SDT, tao ${result.created} don, bo qua ${result.skipped}`
    );
    return result;
  } catch (err) {
    console.error("[auto-order] quet lai loi:", err);
    return result;
  }
}

/**
 * Chay quet lai toi da 1 lan moi RECONCILE_INTERVAL_MS (15 phut) — dung
 * cho duong poll nen (goi lien tuc). Tra ve null neu chua toi luot.
 * Cron endpoint goi thang reconcileMissingAutoOrders() (khong gioi han).
 */
export async function maybeReconcileMissingAutoOrders(): Promise<ReconcileResult | null> {
  try {
    const prisma = getPrisma();
    const row = await prisma.appConfig.findUnique({ where: { key: RECONCILE_LAST_RUN_KEY } });
    const last = row?.value ? new Date(row.value).getTime() : 0;
    if (Date.now() - last < RECONCILE_INTERVAL_MS) return null;
    // Ghi moc truoc (claim luot chay) de 2 poll song song khong quet chong.
    await prisma.appConfig.upsert({
      where: { key: RECONCILE_LAST_RUN_KEY },
      update: { value: new Date().toISOString() },
      create: { key: RECONCILE_LAST_RUN_KEY, value: new Date().toISOString() },
    });
    return await reconcileMissingAutoOrders();
  } catch (err) {
    console.error("[auto-order] quet lai (poll) loi:", err);
    return null;
  }
}

/** Webhook/manual conversation-level repeat-order check. */
export async function maybeCreateRepeatOrderForConversation(
  conversationId: string
): Promise<AutoOrderResult> {
  try {
    const prisma = getPrisma();
    const conv = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { id: true, customerId: true, channelId: true },
    });
    if (
      !conv ||
      conversationId.startsWith("fb_comment_") ||
      conversationId.startsWith("zalo_group_")
    ) {
      return { created: false, reason: "no-conversation" };
    }
    const since = new Date(Date.now() - AUTO_ORDER_RECENT_WINDOW_MS);
    const [customer, channel, messages, closedOrder] = await Promise.all([
      prisma.customer.findUnique({
        where: { id: conv.customerId },
        select: { name: true, phone: true },
      }),
      prisma.channel.findUnique({
        where: { id: conv.channelId },
        select: { type: true },
      }),
      prisma.message.findMany({
        where: {
          conversationId,
          senderType: { in: ["CUSTOMER", "AGENT"] },
          createdAt: { gte: since },
        },
        select: { id: true, content: true, createdAt: true, senderType: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 200,
      }),
      // Chi don DA GIAO moi tinh khach cu (don huy/hoan thi khong), va
      // lay SDT cua don do lam du phong khi ho so thieu SDT.
      prisma.order.findFirst({
        where: { customerId: conv.customerId, status: "DELIVERED" },
        select: { id: true, customerPhone: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    const intent = detectRepeatOrderIntent(messages, { isReturningCustomer: Boolean(closedOrder) });
    if (!intent) return { created: false, reason: "no-repeat-intent" };
    const repeatPhone = customer?.phone || closedOrder?.customerPhone || "";
    if (!normalizeVietnamesePhone(repeatPhone)) {
      return { created: false, reason: "invalid-phone" };
    }
    const isZalo = channel?.type === "ZALO_PERSONAL";
    return maybeCreateOrderFromPhone({
      customerId: conv.customerId,
      customerName: customer?.name || "",
      phoneRaw: repeatPhone,
      conversationId,
      channelId: conv.channelId,
      pageId:
        !isZalo && conv.channelId.startsWith("fb_")
          ? conv.channelId.slice(3)
          : undefined,
      messageCreatedAt: intent.messageCreatedAt,
      source: isZalo ? "zalo" : "facebook",
      creationSource: "auto_repeat_order_chat",
      creationReason: JSON.stringify({ score: intent.score, threshold: intent.threshold, reasons: intent.reasons, messageId: intent.messageId, confirmationMessageId: intent.confirmationMessageId }),
    });
  } catch (err) {
    console.error("[auto-order] repeat conversation loi:", err);
    return { created: false, reason: "error" };
  }
}
