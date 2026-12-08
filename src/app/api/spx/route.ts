import { NextRequest, NextResponse } from "next/server";
import { saveOrder, getProductsForOrderItems, ORDER_SELECT } from "@/lib/dataStorage";
import { getPrisma } from "@/lib/prisma";
import { toOrder } from "@/lib/mappers";
import { getSpxConfig, saveSpxConfig, publicSpxConfig } from "@/lib/spxConfig";
import {
  spxCreateOrder,
  spxCancelOrder,
  spxTrackOrders,
  spxCheckFee,
  spxGetOrderFee,
  spxGetWaybill,
  spxUpdateOrderV2,
  nextPickupTimestamp,
  SPX_ORDER_STATUS_TEXT,
  SpxApiError,
} from "@/lib/spxClient";
import {
  validateOrderForCarrier,
  resolveCarrierAddress,
  resolveCarrierPhone,
} from "@/lib/orderShippingValidation";
import {
  getSpxCookieConfig,
  spxCookieCreateOrder,
  spxCookieCheckFee,
  spxCookieTrackOrder,
  spxCookieCancelOrder,
  spxCookieCheckSession,
  SpxCookieSessionExpiredError,
  SpxCookieNotConfiguredError,
  SpxCookieNotFoundError,
} from "@/lib/spxCookieClient";
import { resolveSpxOrderStatus } from "@/lib/spxOrderStatus";
import { syncSpxConversationEvents } from "@/lib/spxConversationEvents";

// Các thao tác SPX trên đơn FB CRM. Mọi key đều nằm phía server, route này
// không bao giờ trả key về client.

function parcelCategoryByWeight(weightKg: number): number {
  if (weightKg < 2) return 1;
  if (weightKg < 10) return 2;
  return 3;
}

function resolveDeliverAddress(order: any) {
  // Dung chung cach tach dia chi voi gate day don (orderShippingValidation)
  // de phi uoc tinh va van don that khong lech nhau.
  const d = resolveCarrierAddress(order);
  if (!d) {
    throw new Error(
      "Địa chỉ nhận hàng chưa đủ (thiếu tỉnh/quận/phường hoặc số nhà/đường) — kiểm tra lại địa chỉ đơn."
    );
  }
  return d;
}

/**
 * Can 1 mon hang (g) — uu tien theo thu tu:
 * 1) weightGrams da luu tren item (snapshot luc tao don),
 * 2) BIEN THE da chon (variantId/sku) — vi du Toi T1 100g, T2 200g,
 * 3) can san pham goc (fallback cho mon khong co bien the).
 * LUU Y: khong duoc lay can san pham truoc bien the — san pham nao cung
 * co weightGrams = 100 nen lay truoc se lam bien the 200g bi tinh nham 100g.
 */
function resolveItemWeightGrams(products: any[], it: any): number {
  if (typeof it.weightGrams === "number" && it.weightGrams > 0) return it.weightGrams;
  const prod: any = (products || []).find(
    (p: any) => p.id === it.productId || p.sku === it.sku
  );
  if (prod) {
    if (Array.isArray(prod.variants)) {
      const v = prod.variants.find((x: any) => x.id === it.variantId || x.sku === it.sku);
      if (v && Number(v.weightGrams) > 0) return Number(v.weightGrams);
    }
    if (Number(prod.weightGrams) > 0) return Number(prod.weightGrams);
  }
  return 0;
}

async function resolveWeightGrams(order: any, products: any[]): Promise<number> {
  if (typeof order.weightGrams === "number" && order.weightGrams > 0) return order.weightGrams;
  let total = 0;
  let known = false;
  for (const it of order.items || []) {
    const w = resolveItemWeightGrams(products, it);
    if (w > 0) {
      known = true;
      total += w * (Number(it.quantity) || 1);
    }
  }
  if (!known || total <= 0) {
    throw new Error("Đơn chưa có cân nặng — mở chi tiết đơn, kiểm tra cân nặng rồi lưu lại trước.");
  }
  return total;
}

/**
 * Item gui sang SPX kem can da phan giai theo bien the — de don cu (item
 * chua luu weightGrams, vi du don 0001) van co item_list day du, khong chi
 * don moi tao sau khi them cot weightGrams.
 */
async function resolveOrderItemsWithWeight(order: any, products: any[]) {
  return (order.items || []).map((it: any) => ({
    name: it.productName || it.sku || "Hàng hóa",
    weightGrams: resolveItemWeightGrams(products, it),
    price: Number(it.unitPrice || it.totalPrice || 0),
    quantity: Number(it.quantity) || 1,
  }));
}

async function senderOrThrow() {
  const config = await getSpxConfig();
  const sender = config?.sender;
  if (!sender || !sender.name || !sender.phone || !sender.state || !sender.city || !sender.detailAddress) {
    throw new Error("Chưa nhập đủ địa chỉ kho/lấy hàng SPX trong cấu hình người gửi SPX.");
  }
  return sender;
}

// Chi lay 1 don theo id (kem items + customer/channel/warehouse nhu
// getOrders) roi map qua toOrder — giong het 1 phan tu cua getOrders()
// nhung khong tai toan bo bang don. Dung cho moi action SPX can don.
async function getSingleOrder(orderId: string) {
  const prisma = getPrisma();
  const row = await prisma.order.findUnique({
    where: { id: orderId },
    select: ORDER_SELECT,
  });
  return row ? toOrder(row) : null;
}

// ---------- ĐƯỜNG COOKIE TẠM THỜI (xem src/lib/spxCookieClient.ts) ----------
// Chỉ chạy khi CHƯA có app-id/app-secret chính thức NHƯNG đã cấu hình SPX_COOKIE.
// Khi API chính thức đã sẵn, nhánh này không bao giờ chạy. Luồng tạo/tra/hủy
// dùng chung gate + cách tách địa chỉ + cách tính cân nặng với đường chính thức,
// chỉ khác chỗ gọi SPX (cookie portal thay vì Open API). Các thao tác khác
// (tính phí, lấy vận đơn, sửa đơn) chỉ có trên API chính thức.
async function handleSpxCookieAction(
  action: string,
  body: any,
  order: any | null
) {
  const cfg = getSpxCookieConfig();
  if (!cfg) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Chưa cấu hình SPX: cần app-id/app-secret chính thức hoặc cookie phiên SPX (SPX_COOKIE trong .env.local).",
        code: "SPX_NOT_CONFIGURED",
      },
      { status: 400 }
    );
  }

  if (action === "test") {
    const check = await spxCookieCheckSession();
    return NextResponse.json({ success: check.ok, via: "cookie", data: check });
  }

  if (!order) {
    return NextResponse.json({ success: false, error: "Không tìm thấy đơn hàng" }, { status: 404 });
  }

  if (action === "fee") {
    // Ước tính phí qua portal (đường cookie) — CHẠY ĐÚNG luồng check có mã
    // giảm như khi tạo đơn thật nên phí trả về đã trừ mã (vd 11000 thay vì
    // 15000). Trước đây action này rơi xuống lỗi SPX_COOKIE_LIMITED.
    const s = await senderOrThrow();
    const d = resolveDeliverAddress(order);
    const products = await getProductsForOrderItems(order.items || []);
    const grams = await resolveWeightGrams(order, products);
    const pickupTime = nextPickupTimestamp();
    const isCod = order.paymentMethod === "COD" && Number(order.codAmount || 0) > 0;
    const items = await resolveOrderItemsWithWeight(order, products);
    const checked = await spxCookieCheckFee(
      {
        orderCode: order.orderCode || order.code || order.id,
        customerName: order.customerName || "Khách Facebook",
        customerPhone: resolveCarrierPhone(order),
        deliverState: d.state,
        deliverCity: d.city,
        deliverDistrict: d.district,
        deliverDetail: d.detail,
        deliverInstruction: order.printNote || order.internalNote || undefined,
        items,
        totalWeightGrams: grams,
        codAmount: Number(order.codAmount || 0),
        isCod,
      },
      s,
      pickupTime
    );
    const f = checked.fee || {};
    const estimated =
      f.estimated_shipping_fee ?? f.total_shipping_fee ?? f.basic_shipping_fee ?? 0;
    return NextResponse.json({
      success: true,
      via: "cookie",
      data: {
        estimated_shipping_fee: estimated,
        total_shipping_fee: estimated,
        basic_shipping_fee: f.basic_shipping_fee ?? estimated,
        shipping_fee_voucher: f.shipping_fee_voucher ?? checked.voucherDiscount ?? 0,
        voucher_code: checked.voucherCode || "",
        voucher_discount: checked.voucherDiscount || 0,
      },
    });
  }

  if (action === "create") {
    if (order.carrierTrackingCode) {
      return NextResponse.json(
        { success: false, error: `Đơn đã có mã vận đơn ${order.carrierTrackingCode}, không tạo lại.` },
        { status: 400 }
      );
    }
    const check = validateOrderForCarrier(order, { strictAddress: true });
    if (!check.ok) {
      return NextResponse.json(
        {
          success: false,
          error: `Đơn ${order.orderCode || order.code || order.id} chưa đủ thông tin để tạo vận đơn: thiếu ${check.missingLabels.join(", ")}.`,
          missing: check.missing,
        },
        { status: 400 }
      );
    }
    const s = await senderOrThrow();
    const d = resolveDeliverAddress(order);
    const products = await getProductsForOrderItems(order.items || []);
    const grams = await resolveWeightGrams(order, products);
    const pickupTime = nextPickupTimestamp();
    const isCod = order.paymentMethod === "COD" && Number(order.codAmount || 0) > 0;
    const items = await resolveOrderItemsWithWeight(order, products);
    const created = await spxCookieCreateOrder(
      {
        orderCode: order.orderCode || order.code || order.id,
        customerName: order.customerName || "Khách Facebook",
        customerPhone: resolveCarrierPhone(order),
        deliverState: d.state,
        deliverCity: d.city,
        deliverDistrict: d.district,
        deliverDetail: d.detail,
        deliverInstruction: order.printNote || order.internalNote || undefined,
        items,
        totalWeightGrams: grams,
        codAmount: Number(order.codAmount || 0),
        isCod,
      },
      s,
      pickupTime
    );
    (order as any).carrierProvider = "SPX";
    (order as any).carrierTrackingCode = created.trackingNo;
    (order as any).spxOrderSn = created.orderSn || undefined;
    (order as any).spxPickupTime = pickupTime;
    (order as any).carrierFee = created.fee ?? 0;
    (order as any).spxTrackingLink = created.trackingLink || "";
    (order as any).spxStatus = 3;
    (order as any).spxStatusText = SPX_ORDER_STATUS_TEXT[3];
    (order as any).updatedAt = new Date().toISOString();
    await saveOrder(order);
    // L8 (dot Vercel 04/12): khong tra `raw` portal ve frontend.
    const { raw: _rawCreated, ...createdPublic } = created as any;
    // Trả cả 2 kiểu tên trường (trackingNo/tracking_no, fee/
    // estimated_shipping_fee...) để modal chi tiết đơn (đọc kiểu API chính
    // thức) và bulkPushToCarrier (đọc trackingNo) đều nhận đúng mã + phí
    // SAU mã giảm. carrierFee lưu DB ở trên đã là phí sau giảm.
    return NextResponse.json({
      success: true,
      via: "cookie",
      data: {
        ...createdPublic,
        trackingNo: created.trackingNo,
        tracking_no: created.trackingNo,
        order_sn: created.orderSn,
        fee: created.fee,
        estimated_shipping_fee: created.fee,
        total_shipping_fee: created.fee,
        basic_shipping_fee: created.basicFee ?? created.fee,
        trackingLink: created.trackingLink,
        tracking_link: created.trackingLink,
        voucher_code: created.voucherCode || "",
        voucher_discount: created.voucherDiscount || 0,
      },
    });
  }

  if (action === "track") {
    const trackingNo = body.trackingNo || order.carrierTrackingCode;
    if (!trackingNo) {
      return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
    }
    const info = await spxCookieTrackOrder(trackingNo, { verifyNotFound: true });
    if (body.orderId) {
      // Đường cookie không map được mã nhóm trạng thái của portal sang mã số
      // của API chính thức nên chỉ cập nhật spxStatus khi có số; chữ trạng
      // thái thì cập nhật được từ tên nhóm/mốc hành trình của portal.
      if (typeof info.orderStatus === "number") {
        (order as any).spxStatus = info.orderStatus;
      }
      if (info.statusText) {
        (order as any).spxStatusText = info.statusText;
      }
      // Trang thai don di theo SPX (giong cron spx-tracking-refresh):
      // lay hang -> SHIPPED, giao thanh cong -> DELIVERED, hoan ->
      // RETURNED, chi khi don con dang van chuyen.
      const _spxNewStatus = resolveSpxOrderStatus(
        info,
        String((order as any).status || "")
      );
      if (_spxNewStatus) (order as any).status = _spxNewStatus;
      (order as any).updatedAt = new Date().toISOString();
      // Chi cap nhat trang thai SPX, khong ghi lai toan bo don/items bang
      // upsert. Loi ghi DB khong duoc lam mat ket qua hanh trinh da tra duoc.
      try {
        const updateData: Record<string, unknown> = {};
        if (typeof info.orderStatus === "number") updateData.spxStatus = info.orderStatus;
        if (info.statusText) updateData.spxStatusText = info.statusText;
        if (_spxNewStatus) updateData.status = _spxNewStatus;
        if (Object.keys(updateData).length > 0) {
          await getPrisma().order.update({
            where: { id: order.id },
            data: updateData as any,
          });
        }
      } catch (persistErr) {
        console.error("[spx track] cap nhat trang thai don loi:", persistErr);
      }
      // Cung fallback nhu cron refresh: hien moc SPX that trong hoi
      // thoai bang su kien he thong chong trung, ke ca khi Meta khong
      // tra noi dung tin template. Loi ghi su kien khong lam hong tra
      // cuu hanh trinh.
      try {
        await syncSpxConversationEvents(getPrisma(), {
          trackingCode: String(trackingNo),
          info,
          order,
        });
      } catch (eventErr) {
        console.error("[spx track] ghi su kien hoi thoai loi:", eventErr);
      }
    }
    // L8 (dot Vercel 04/12): khong tra `raw` portal ve frontend — raw chua
    // SDT/dia chi khach. Chi tra cac truong da map o tren.
    const { raw: _rawTrack, ...trackPublic } = info;
    return NextResponse.json({ success: true, via: "cookie", data: trackPublic });
  }

  if (action === "cancel") {
    const trackingNo = body.trackingNo || order.carrierTrackingCode;
    if (!trackingNo) {
      return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
    }
    // Ưu tiên order_sn đã lưu lúc tạo đơn (portal hủy theo order_sn);
    // chưa có thì hàm cancel tự tra order_sn từ mã vận đơn.
    const result = await spxCookieCancelOrder(
      (order as any).spxOrderSn || trackingNo,
      Number(body.reason) || 2
    );
    // SPX hủy thất bại (nằm trong fail_list) thì KHÔNG được ghi
    // spxStatus = 8 — trả lỗi thật để app không hiện "Đã hủy" trong khi
    // vận đơn vẫn sống (store hủy đơn local nhưng giữ nguyên spxStatus
    // và báo lỗi SPX cho người dùng).
    // L8 (dot Vercel 04/12): khong tra `raw` portal ve frontend — raw cua
    // cancel la list_all_order (chua SDT/dia chi cua nhieu don).
    const { raw: _rawCancel, ...cancelPublic } = result as any;
    if (result.failed && result.failed.length > 0) {
      return NextResponse.json(
        {
          success: false,
          via: "cookie",
          error: `Hủy vận đơn SPX thất bại${result.raw?.message ? `: ${result.raw.message}` : ""}. Mã vận đơn vẫn còn hiệu lực.`,
          data: cancelPublic,
        },
        { status: 502 }
      );
    }
    (order as any).spxStatus = 8;
    (order as any).spxStatusText = SPX_ORDER_STATUS_TEXT[8];
    (order as any).updatedAt = new Date().toISOString();
    await saveOrder(order);
    return NextResponse.json({ success: true, via: "cookie", data: cancelPublic });
  }

  return NextResponse.json(
    {
      success: false,
      error: `Đường cookie tạm chỉ hỗ trợ tạo đơn / tra hành trình / hủy đơn / kiểm tra phiên. Thao tác "${action}" cần API chính thức SPX.`,
      code: "SPX_COOKIE_LIMITED",
    },
    { status: 400 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body.action;

    // Cau hinh SPX (khong can don hang): luu / doc dia chi lay hang cua
    // shop. Duong cookie chi can sender (khong can key chinh thuc) nen
    // phai cho luu sender rieng; dat truoc nhanh cookie de luon chay.
    if (action === "status") {
      return NextResponse.json({ success: true, data: { spx: await publicSpxConfig() } });
    }
    if (action === "save-config") {
      const s = (body.sender || {}) as any;
      // Địa chỉ kho/lấy hàng SPX lưu riêng tại đây, tách khỏi địa chỉ
      // in trên nhãn và địa chỉ kho GV01.
      const sender = {
        name: String(s.name || "").trim(),
        phone: String(s.phone || "").trim(),
        state: String(s.state || "").trim(),
        city: String(s.city || "").trim(),
        district: String(s.district || "").trim(),
        detailAddress: String(s.detailAddress || "").trim(),
      };
      if (!sender.name || !sender.phone || !sender.state || !sender.city || !sender.detailAddress) {
        return NextResponse.json(
          {
            success: false,
            error: "Chưa đủ địa chỉ kho/lấy hàng SPX: cần tên người gửi, SĐT, tỉnh, quận/huyện và số nhà/đường.",
          },
          { status: 400 }
        );
      }
      const saved = await saveSpxConfig({
        sender,
        ...(body.payer === "SHOP" || body.payer === "CUSTOMER" ? { payer: body.payer } : {}),
      });
      if (!saved) {
        return NextResponse.json({ success: false, error: "Không lưu được cấu hình SPX." }, { status: 500 });
      }
      return NextResponse.json({ success: true, data: { spx: await publicSpxConfig() } });
    }

    // Chi tai 1 don theo body.orderId (khong tai toan bo bang don nhu
    // truoc). Action khong can don (status/save-config/test) da tra ve
    // o tren; action can don ma thieu orderId thi order = null -> 404.
    const order = body.orderId ? await getSingleOrder(body.orderId) : null;

    // Đường cookie tạm thời: chỉ khi đã cấu hình SPX_COOKIE mà chưa có API
    // chính thức. Khi không có cookie thì nhánh này không tốn gì (đọc env).
    if (getSpxCookieConfig()) {
      const officialCfg = await getSpxConfig();
      const officialReady = !!(officialCfg?.appId && officialCfg?.appSecret);
      if (!officialReady) {
        try {
          return await handleSpxCookieAction(action, body, order);
        } catch (e: any) {
          if (e instanceof SpxCookieSessionExpiredError) {
            return NextResponse.json(
              { success: false, error: e.message, code: e.code, via: "cookie" },
              { status: 401 }
            );
          }
          if (e instanceof SpxCookieNotConfiguredError) {
            return NextResponse.json(
              { success: false, error: e.message, code: e.code, via: "cookie" },
              { status: 400 }
            );
          }
          if (e instanceof SpxCookieNotFoundError) {
            return NextResponse.json(
              { success: false, error: e.message, code: e.code, via: "cookie" },
              { status: 404 }
            );
          }
          throw e;
        }
      }
    }

    if (action === "test") {
      // Kiểm tra kết nối bằng một lệnh chỉ đọc: tính phí mẫu giao nội tỉnh.
      const s = await senderOrThrow();
      const data = await spxCheckFee({
        pickupState: s.state,
        pickupCity: s.city,
        pickupDistrict: s.district,
        deliverState: s.state,
        deliverCity: s.city,
        deliverDistrict: s.district,
        weightKg: 0.5,
        isCod: false,
        parcelCategory: 1,
      });
      return NextResponse.json({ success: true, data });
    }

    if (!order) {
      return NextResponse.json({ success: false, error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }

    if (action === "fee") {
      const s = await senderOrThrow();
      const d = resolveDeliverAddress(order);
      const grams = await resolveWeightGrams(order, await getProductsForOrderItems(order.items || []));
      const isCod = order.paymentMethod === "COD" && Number(order.codAmount || 0) > 0;
      const data = await spxCheckFee({
        pickupState: s.state,
        pickupCity: s.city,
        pickupDistrict: s.district,
        deliverState: d.state,
        deliverCity: d.city,
        deliverDistrict: d.district,
        weightKg: grams / 1000,
        isCod,
        parcelCategory: parcelCategoryByWeight(grams / 1000),
      });
      return NextResponse.json({ success: true, data });
    }

    if (action === "create") {
      if (order.carrierTrackingCode) {
        return NextResponse.json(
          { success: false, error: `Đơn đã có mã vận đơn ${order.carrierTrackingCode}, không tạo lại.` },
          { status: 400 }
        );
      }
      // Gate: don phai co du SDT + dia chi + san pham moi cho tao van don.
      // Dia chi o day can tach duoc day du (tinh/quan/phuong + so nha)
      // vi API SPX can du 4 phan; day don hang loat chi can dia chi
      // "nhan ra duoc" (xem validateOrderForCarrier).
      const check = validateOrderForCarrier(order, { strictAddress: true });
      if (!check.ok) {
        return NextResponse.json(
          {
            success: false,
            error: `Đơn ${order.orderCode || order.code || order.id} chưa đủ thông tin để tạo vận đơn: thiếu ${check.missingLabels.join(", ")}.`,
            missing: check.missing,
          },
          { status: 400 }
        );
      }
      const s = await senderOrThrow();
      const d = resolveDeliverAddress(order);
      const products = await getProductsForOrderItems(order.items || []);
      const grams = await resolveWeightGrams(order, products);
      const pickupTime = nextPickupTimestamp();
      const isCod = order.paymentMethod === "COD" && Number(order.codAmount || 0) > 0;
      const items = await resolveOrderItemsWithWeight(order, products);
      const created = await spxCreateOrder({
        orderCode: order.orderCode || order.code || order.id,
        customerName: order.customerName || "Khách Facebook",
        customerPhone: resolveCarrierPhone(order),
        deliverState: d.state,
        deliverCity: d.city,
        deliverDistrict: d.district,
        deliverDetail: d.detail,
        deliverInstruction: order.printNote || order.internalNote || undefined,
        items,
        totalWeightGrams: grams,
        codAmount: Number(order.codAmount || 0),
        isCod,
      }, pickupTime);
      (order as any).carrierProvider = "SPX";
      (order as any).carrierTrackingCode = created.tracking_no;
      (order as any).spxPickupTime = pickupTime;
      (order as any).carrierFee =
        created.estimated_shipping_fee ?? created.total_shipping_fee ?? created.basic_shipping_fee ?? 0;
      (order as any).spxTrackingLink = created.tracking_link || "";
      (order as any).spxStatus = 3;
      (order as any).spxStatusText = SPX_ORDER_STATUS_TEXT[3];
      (order as any).updatedAt = new Date().toISOString();
      await saveOrder(order);
      return NextResponse.json({ success: true, data: created });
    }

    if (action === "track") {
      const trackingNo = body.trackingNo || order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      const list = await spxTrackOrders([trackingNo]);
      const info = list[0];
      if (!info) {
        return NextResponse.json({ success: false, error: "SPX không trả về hành trình cho mã này" }, { status: 404 });
      }
      if (body.orderId && typeof info.order_status === "number") {
        (order as any).spxStatus = info.order_status;
        (order as any).spxStatusText =
          SPX_ORDER_STATUS_TEXT[info.order_status] || `Trạng thái ${info.order_status}`;
        (order as any).updatedAt = new Date().toISOString();
        try {
          await getPrisma().order.update({
            where: { id: order.id },
            data: {
              spxStatus: info.order_status,
              spxStatusText: (order as any).spxStatusText,
            },
          });
        } catch (persistErr) {
          console.error("[spx track] cap nhat trang thai don loi:", persistErr);
        }
      }
      return NextResponse.json({ success: true, data: info });
    }

    if (action === "cancel") {
      const trackingNo = body.trackingNo || order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      const result = await spxCancelOrder(trackingNo, Number(body.reason) || 2);
      (order as any).spxStatus = 8;
      (order as any).spxStatusText = SPX_ORDER_STATUS_TEXT[8];
      (order as any).updatedAt = new Date().toISOString();
      await saveOrder(order);
      return NextResponse.json({ success: true, data: result });
    }

    if (action === "waybill") {
      const trackingNo = body.trackingNo || order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      const result = await spxGetWaybill(trackingNo);
      return NextResponse.json({ success: true, data: result });
    }

    if (action === "order-fee") {
      const data = await spxGetOrderFee({
        orderId: order.orderCode || order.code || undefined,
        trackingNo: order.carrierTrackingCode || undefined,
      });
      return NextResponse.json({ success: true, data });
    }

    if (action === "update") {
      // Sửa đơn qua Update V2: phải gửi đủ toàn bộ thông tin đơn (trường nào thiếu
      // sẽ bị ghi đè thành 0), nên xây lại payload từ đơn FB CRM rồi áp thay đổi.
      // Sau khi sửa, vận đơn cần in lại (needReprintAwb).
      const trackingNo = body.trackingNo || order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      const config = await getSpxConfig();
      const s = await senderOrThrow();
      const d = resolveDeliverAddress(order);
      const products = await getProductsForOrderItems(order.items || []);
      const grams = await resolveWeightGrams(order, products);
      const items = await resolveOrderItemsWithWeight(order, products);
      const itemNames = items.map((it: any) => `${it.name} x${it.quantity}`).join(", ");
      const newCod = body.codAmount !== undefined ? Number(body.codAmount) : Number(order.codAmount || 0);
      const newIsCod =
        body.isCod !== undefined ? !!body.isCod : order.paymentMethod === "COD" && newCod > 0;
      const result = await spxUpdateOrderV2({
        trackingNo,
        orderId: order.orderCode || order.code || order.id,
        sender: s,
        deliver: {
          name: body.deliverName || order.customerName || "Khách Facebook",
          phone: body.deliverPhone || order.customerPhone || "",
          state: body.deliverState || d.state,
          city: body.deliverCity || d.city,
          district: body.deliverDistrict || d.district,
          detailAddress: body.deliverDetail || d.detail,
          instruction: order.printNote || order.internalNote || undefined,
        },
        parcelWeightKg: grams / 1000,
        parcelItemName: itemNames || "Hàng hóa",
        parcelItemQuantity: items.reduce((sum: number, it: any) => sum + (it.quantity || 1), 0),
        itemList: items.length > 0 && items.every((it: any) => it.weightGrams > 0) ? items : undefined,
        paymentRole: config?.payer === "SHOP" ? 1 : 2,
        codCollection: newIsCod ? 1 : 0,
        codAmount: newCod,
        pickupTime:
          typeof order.spxPickupTime === "number" ? order.spxPickupTime : nextPickupTimestamp(),
      });
      if (body.codAmount !== undefined) {
        (order as any).codAmount = newCod;
        (order as any).updatedAt = new Date().toISOString();
        await saveOrder(order);
      }
      return NextResponse.json({ success: true, data: result, needReprintAwb: true });
    }

    return NextResponse.json({ success: false, error: "Action không hỗ trợ" }, { status: 400 });
  } catch (error: any) {
    if (error instanceof SpxApiError) {
      // L4 (dot Vercel 04/12): khong forward debugMsg cua SPX ve frontend.
      return NextResponse.json(
        { success: false, error: error.message, retCode: error.retCode },
        { status: 502 }
      );
    }
    console.error("[spx] loi xu ly:", error);
    const rawMessage = String(error?.message || "");
    const isTechnical =
      /prisma|invalid .*invocation|database|connection|econn|timeout|stack/i.test(
        rawMessage
      );
    return NextResponse.json(
      {
        success: false,
        error: isTechnical
          ? "Chưa xử lý được yêu cầu SPX. Vui lòng thử lại."
          : rawMessage || "Chưa xử lý được yêu cầu SPX. Vui lòng thử lại.",
      },
      { status: 500 }
    );
  }
}
