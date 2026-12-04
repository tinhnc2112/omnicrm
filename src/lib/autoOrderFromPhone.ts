/**
 * Tu tao don khi khach gui SDT trong doan chat (ban don gian).
 *
 * Luong: tin KHACH moi that su (qua poll Graph / webhook / Zalo) co chua
 * SDT di dong VN -> tu tao 1 don trang thai NEW, chi co ten khach + SDT.
 * Khong dien dia chi, khong dien san pham, khong day DVVC — sale lam tay.
 *
 * Chong tao trung (2 lop):
 *  1. Chi xu ly tin MOI: messageCreatedAt phai trong vong
 *     AUTO_ORDER_RECENT_WINDOW_MS (10 phut) truoc luc xu ly. Tin dong bo /
 *     backfill lich su cu (gio/ngay truoc) bi chan ngay — neu khong, dot
 *     backfill 5 ngay sap toi se sinh hang loat don tu tin cu.
 *  2. Chi tao khi khach CHUA co don dang mo. Don da dong la CANCELLED /
 *     RETURNED / DELIVERED — khach co don dong roi van duoc tao don moi.
 *     Kiem tra theo ca customerId va theo SDT (da chuan hoa) de khach
 *     nhan tu 2 Trang/kênh khac nhau cung khong bi tao 2 don.
 *
 * Ham nay KHONG bao gio nem loi ra ngoai (tra ve { created: false }) de
 * luong luu tin nhan (poll/sync/webhook) khong bao gio hong vi tu tao don.
 */
import { getPrisma } from "./prisma";
import { normalizeVietnamesePhone } from "./vietnameseAddressParser";

/** Tin gui truoc thoi diem nay thi khong tu tao don (chan backfill/lich su). */
export const AUTO_ORDER_RECENT_WINDOW_MS = 10 * 60 * 1000;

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
}

export interface AutoOrderResult {
  created: boolean;
  orderId?: string;
  orderCode?: string;
  phone?: string;
  /** Ly do khi khong tao: old-message | invalid-phone | has-open-order | no-channel | no-warehouse | invalid-time | error */
  reason?: string;
  existingOrderCode?: string;
}

export async function maybeCreateOrderFromPhone(
  input: AutoOrderInput
): Promise<AutoOrderResult> {
  try {
    // 1. Chi tin moi that (trong 10 phut) moi duoc tao don.
    const now = Date.now();
    const msgMs = new Date(input.messageCreatedAt).getTime();
    if (Number.isNaN(msgMs)) return { created: false, reason: "invalid-time" };
    if (now - msgMs > AUTO_ORDER_RECENT_WINDOW_MS) {
      return { created: false, reason: "old-message" };
    }

    const phone = normalizeVietnamesePhone(input.phoneRaw);
    if (!phone) return { created: false, reason: "invalid-phone" };

    const prisma = getPrisma();

    // 2. Chong trung: khach (hoac SDT) da co don mo thi thoi.
    const openOrders = await prisma.order.findMany({
      where: { status: { notIn: [...AUTO_ORDER_CLOSED_STATUSES] } },
      select: { id: true, code: true, customerId: true, customerPhone: true },
    });
    const clash = openOrders.find(
      (o) =>
        o.customerId === input.customerId ||
        (o.customerPhone ? normalizeVietnamesePhone(o.customerPhone) === phone : false)
    );
    if (clash) {
      return { created: false, reason: "has-open-order", existingOrderCode: clash.code };
    }

    // 3. Kenh: chi dung kenh da co trong Neon (giong POST /api/orders ban
    // moi — khong tu tao kenh placeholder). Facebook: uu tien fb_<pageId>,
    // roi Trang dang ket noi (isCombined truoc). Zalo: "zalo-personal".
    let channelRow = null as any;
    const requestedChannelId =
      input.channelId || (input.pageId ? `fb_${input.pageId}` : "");
    if (requestedChannelId) {
      channelRow = await prisma.channel.findUnique({ where: { id: requestedChannelId } });
      if (channelRow && !channelRow.isConnected) channelRow = null;
    }
    if (!channelRow) {
      if (input.source === "zalo") {
        channelRow = await prisma.channel.findFirst({
          where: { type: "ZALO_PERSONAL", isConnected: true },
          orderBy: { createdAt: "asc" },
        });
      } else {
        channelRow = await prisma.channel.findFirst({
          where: { type: "FACEBOOK_PAGE", isConnected: true },
          orderBy: [{ isCombined: "desc" }, { createdAt: "asc" }],
        });
      }
    }
    if (!channelRow) return { created: false, reason: "no-channel" };

    // 4. Kho mac dinh (don khong co san pham nen khong tru ton kho).
    let warehouse = await prisma.warehouse.findFirst({ where: { isDefault: true } });
    if (!warehouse) warehouse = await prisma.warehouse.findFirst();
    if (!warehouse) return { created: false, reason: "no-warehouse" };

    // 5. Ma don chay tu 0001 (giong POST /api/orders).
    const allCodes = await prisma.order.findMany({ select: { code: true } });
    let maxNum = 0;
    for (const r of allCodes) {
      const n = /^\d+$/.test(r.code || "") ? parseInt(r.code, 10) : 0;
      if (n > maxNum) maxNum = n;
    }
    const orderCode = String(maxNum + 1).padStart(4, "0");
    const customerName = (input.customerName || "").trim() || "Khách Facebook";

    const created = await prisma.order.create({
      data: {
        id: `order_${Date.now()}`,
        code: orderCode,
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
        internalNote: "Tự tạo khi khách gửi SĐT trong chat",
        printNote: null,
        carrierProvider: null,
        tags: [],
        pageId: input.pageId || null,
        pageName:
          input.pageName || (input.source === "zalo" ? "Zalo cá nhân" : "Fanpage Facebook"),
        customerAddress: null,
      },
    });

    // Danh dau hoi thoai da co don (hien huy hieu o danh sach Hoi thoai).
    if (input.conversationId) {
      await prisma.conversation.updateMany({
        where: { id: input.conversationId },
        data: { hasOrder: true },
      });
    }

    console.log(
      `[auto-order] da tao don ${orderCode} cho khach ${input.customerId} (${phone}) tu ${input.source}`
    );
    return { created: true, orderId: created.id, orderCode, phone };
  } catch (err) {
    console.error("[auto-order] loi:", err);
    return { created: false, reason: "error" };
  }
}
