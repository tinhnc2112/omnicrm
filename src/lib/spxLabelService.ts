// Sinh nhan van don SPX cho 1 hoac nhieu don.
// Truoc day moi nhan doc getOrders() + getProducts() TOAN BANG, in N
// nhan la N lan quet toan bo don/san pham. Nay: 1 query don theo id +
// 1 query san pham cua cac mon trong do (getOrdersForLabels), cau hinh
// nguoi gui + mau nhan + so lan in doc 1 lan cho ca lo. SORT_CODE van
// tra cuu SPX tung ma van don (API khong co bulk) nhung chay song song
// co gioi han va loi thi de trong, van in duoc nhan.
//
// Mau nhan va so lan in luu ben vung trong Neon (spxLabelStorage).
import QRCode from "qrcode";
import {
  getOrdersForLabels,
  getWarehouses,
  type LabelOrderRow,
  type LabelProductRow,
} from "./dataStorage";
import { getSpxConfig } from "./spxConfig";
import { spxCookieTrackOrder, spxCookieGetSortCode } from "./spxCookieClient";
import {
  SPX_LABEL_TEMPLATE_DEFAULT,
  fillSpxLabelTemplate,
  labelProductDisplayName,
  maskVnPhone,
  escapeHtml,
  type SpxLabelData,
} from "./spxLabelTemplate";
import {
  normalizeSpxLabelSenderAddressMode,
  spxLabelBlockReason,
  warehouseLabelAddress,
  type SpxLabelSenderAddressMode,
} from "./spxLabelQueries";
export {
  normalizeSpxLabelSenderAddressMode,
  spxLabelBlockReason,
  warehouseLabelAddress,
  type SpxLabelSenderAddressMode,
} from "./spxLabelQueries";
import {
  getLabelPrintCounts,
  loadSpxLabelSenderAddress,
  loadSpxLabelTemplate,
  recordLabelPrints,
} from "./spxLabelStorage";
import { baseProductName } from "./utils";
import { code128Svg } from "./code128";

export interface SpxLabelResult {
  orderId: string;
  success: boolean;
  senderAddressMode?: SpxLabelSenderAddressMode;
  senderAddress?: string;
  html?: string;
  trackingCode?: string;
  sortCode?: string;
  printCount?: number;
  error?: string;
  status?: number;
}

async function loadTemplate(): Promise<string> {
  return (await loadSpxLabelTemplate()).html;
}

export async function readPrintCounts(
  orderIds: string[] = []
): Promise<Record<string, number>> {
  return getLabelPrintCounts(orderIds);
}

/**
 * Tang so lan in cho cac don (moi don +1) trong Neon. Don huy/hoan
 * khong duoc ghi lan in (nhan cua chung da bi chan o buildSpxLabels);
 * chung vang mat khoi ket qua de route bao ro thay vi bao thanh cong.
 */
export async function recordPrintCounts(
  orderIds: string[]
): Promise<Record<string, number>> {
  const uniqueIds = [...new Set(orderIds.filter(Boolean))];
  const realIds = uniqueIds.filter((id) => id !== "sample");
  if (realIds.length === 0) return recordLabelPrints(uniqueIds);
  const { orders } = await getOrdersForLabels(realIds);
  const blocked = new Set(
    orders.filter((o) => spxLabelBlockReason(o)).map((o) => o.id)
  );
  return recordLabelPrints(uniqueIds.filter((id) => !blocked.has(id)));
}

function composeAddress(parts: (string | undefined | null)[]): string {
  return parts
    .map((p) => (p || "").trim())
    .filter(Boolean)
    .join(", ");
}

function printTimeText(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  return `${hh}:${mm} ${dd}/${mo}/${d.getFullYear()}`;
}

/**
 * Can 1 don vi cua mon hang (g) — uu tien: can da luu tren mon, roi
 * BIEN THE da chon (variantId/sku), roi can san pham goc.
 */
function resolveItemWeightGrams(
  product: LabelProductRow | undefined,
  item: LabelOrderRow["items"][number]
): number {
  if (typeof item.weightGrams === "number" && item.weightGrams > 0) return item.weightGrams;
  if (product) {
    const variant = product.variants.find(
      (v) => v.id === item.variantId || v.sku === item.sku
    );
    if (variant && Number(variant.weightGrams) > 0) return Number(variant.weightGrams);
    if (Number(product.weightGrams) > 0) return Number(product.weightGrams);
  }
  return 0;
}

function buildProductTable(
  items: { name: string; sku?: string; weightGrams: number; quantity: number }[]
): string {
  const rows = items
    .map(
      (it) =>
        `<tr>` +
        `<td style="text-align:left;padding:1px 4px 1px 0;word-break:break-word;">${escapeHtml(labelProductDisplayName(baseProductName(it.name), it.sku))}</td>` +
        `<td style="text-align:center;padding:1px 4px;white-space:nowrap;">${it.weightGrams > 0 ? `${it.weightGrams} g` : ""}</td>` +
        `<td style="text-align:right;padding:1px 0 1px 4px;white-space:nowrap;">${it.quantity}</td>` +
        `</tr>`
    )
    .join("");
  return (
    `<table style="width:100%;border-collapse:collapse;font-size:11px;font-family:Arial,Helvetica,sans-serif;">` +
    `<tr>` +
    `<th style="text-align:left;border-bottom:1px solid #000;padding:1px 4px 1px 0;">Sản phẩm</th>` +
    `<th style="text-align:center;border-bottom:1px solid #000;padding:1px 4px;">KL</th>` +
    `<th style="text-align:right;border-bottom:1px solid #000;padding:1px 0 1px 4px;">SL</th>` +
    `</tr>` +
    rows +
    `</table>`
  );
}

interface LabelInput {
  trackingCode: string;
  senderName: string;
  senderPhone: string;
  senderAddress: string;
  receiverName: string;
  receiverPhone: string;
  receiverAddress: string;
  items: { name: string; sku?: string; weightGrams: number; quantity: number }[];
  sortCode: string;
  printCount: number;
}

async function buildLabelHtml(template: string, input: LabelInput): Promise<string> {
  let qrSvg = "";
  try {
    qrSvg = await QRCode.toString(input.trackingCode, {
      type: "svg",
      margin: 0,
      width: 55,
      errorCorrectionLevel: "M",
    });
  } catch {
    qrSvg = "";
  }
  const data: SpxLabelData = {
    printingCount: input.printCount,
    printingTime: printTimeText(new Date()),
    trackingBarcodeHtml:
      code128Svg(input.trackingCode, { moduleWidth: 1, height: 55 }) +
      `<div style="font-size:18px;font-weight:700;letter-spacing:0.5px;line-height:1.15;font-family:Arial,Helvetica,sans-serif;text-align:left;white-space:nowrap;">${escapeHtml(input.trackingCode)}</div>`,
    labelSenderAddress: input.senderAddress,
    warehouseAddress: input.senderAddress,
    warehousePhoneHidden: maskVnPhone(input.senderPhone),
    shippingAddressHidden:
      input.receiverAddress || (input.receiverName ? `${input.receiverName}` : ""),
    buyerPhoneHidden: maskVnPhone(input.receiverPhone),
    trackingQrHtml: qrSvg,
    sortCode: input.sortCode,
    totalProductQuantity: input.items.reduce((s, it) => s + (it.quantity || 0), 0),
    productCustom: buildProductTable(input.items),
  };
  const filled = fillSpxLabelTemplate(template, data);
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<style>@page{size:75mm 80mm;margin:0}html,body{margin:0;padding:0;background:#fff;width:75mm;height:80mm;overflow:hidden}*{ -webkit-print-color-adjust:exact;print-color-adjust:exact}</style>` +
    `</head><body>${filled}</body></html>`
  );
}

interface LabelSender {
  senderName: string;
  senderPhone: string;
  senderAddress: string;
}

async function loadLabelSender(): Promise<LabelSender> {
  const [labelAddress, config] = await Promise.all([
    loadSpxLabelSenderAddress(),
    getSpxConfig().catch(() => null),
  ]);
  return {
    senderName: config?.sender?.name || "",
    senderPhone: config?.sender?.phone || "",
    // Mặc định là địa chỉ shop cấu hình riêng cho nhãn. Địa chỉ kho chỉ
    // được dùng khi anh chủ động chọn trong modal in nhãn.
    senderAddress: labelAddress,
  };
}

async function lookupSortCode(trackingCode: string): Promise<string> {
  try {
    const info = await spxCookieTrackOrder(trackingCode);
    const sci = (info as any)?.raw?.sort_code_info || {};
    const sortCode = sci.r_first_sort_code || sci.r_third_sort_code || "";
    return sortCode || (await spxCookieGetSortCode(trackingCode));
  } catch {
    return "";
  }
}

/** Chay song song co gioi han (tra cuu SPX tung ma van don). */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  );
  return results;
}

// Dữ liệu xem trước mẫu: ghi rõ là mẫu ở mọi trường, không dùng mã vận
// đơn/tên/SĐT/địa chỉ trông như dữ liệu thật.
const SAMPLE = {
  trackingCode: "SPX-MAU-KHONG-PHAI-VAN-DON-THAT",
  receiverName: "Khách mẫu — không phải đơn thật",
  receiverPhone: "0000000000",
  receiverAddress: "Địa chỉ mẫu — không dùng để giao hàng",
  items: [
    { name: "Sản phẩm mẫu", weightGrams: 100, quantity: 1 },
  ],
  sortCode: "MAU",
};

/**
 * Sinh nhan cho danh sach don, giu dung thu tu dau vao (don trung lap
 * chi sinh 1 lan roi dung lai). Moi phan tu co success/error rieng de
 * in hang loat khong hong ca lo vi 1 don thieu ma van don.
 */
export async function buildSpxLabels(
  orderIds: string[],
  senderAddressModeInput: unknown = "shop"
): Promise<SpxLabelResult[]> {
  const senderAddressMode = normalizeSpxLabelSenderAddressMode(
    senderAddressModeInput
  );
  const uniqueIds = [...new Set(orderIds.filter(Boolean))];
  const [template, sender, counts, labelData] = await Promise.all([
    loadTemplate(),
    loadLabelSender(),
    readPrintCounts(uniqueIds),
    getOrdersForLabels(uniqueIds.filter((id) => id !== "sample")),
  ]);
  const orderById = new Map(labelData.orders.map((o) => [o.id, o]));
  const productById = new Map(labelData.products.map((p) => [p.id, p]));
  const productBySku = new Map(labelData.products.map((p) => [p.sku, p]));
  const needsDefaultWarehouse =
    senderAddressMode === "warehouse" &&
    (uniqueIds.includes("sample") ||
      labelData.orders.some((o) => !warehouseLabelAddress(o.warehouse)));
  const warehouses = needsDefaultWarehouse
    ? await getWarehouses().catch(() => [])
    : [];
  const defaultWarehouse =
    warehouses.find((w) => w.isDefault) || warehouses[0];
  const senderForOrder = (order?: LabelOrderRow): LabelSender => ({
    ...sender,
    senderAddress:
      senderAddressMode === "warehouse"
        ? warehouseLabelAddress(order?.warehouse) ||
          warehouseLabelAddress(defaultWarehouse) ||
          sender.senderAddress
        : sender.senderAddress,
  });

  const results = await mapWithConcurrency(uniqueIds, 5, async (orderId) => {
    if (orderId === "sample") {
      const sampleSender = senderForOrder();
      const html = await buildLabelHtml(template, {
        ...SAMPLE,
        ...sampleSender,
        printCount: (counts[orderId] || 0) + 1,
      });
      return {
        orderId,
        success: true,
        senderAddressMode,
        senderAddress: sampleSender.senderAddress,
        html,
        trackingCode: SAMPLE.trackingCode,
        sortCode: SAMPLE.sortCode,
        printCount: (counts[orderId] || 0) + 1,
      } satisfies SpxLabelResult;
    }

    const order = orderById.get(orderId);
    if (!order) {
      return {
        orderId,
        success: false,
        error: "Không tìm thấy đơn hàng.",
        status: 404,
      } satisfies SpxLabelResult;
    }
    const blockReason = spxLabelBlockReason(order);
    if (blockReason) {
      return {
        orderId,
        success: false,
        error: blockReason,
        status: 409,
      } satisfies SpxLabelResult;
    }
    const trackingCode = (order.carrierTrackingCode || "").trim();
    if (!trackingCode) {
      return {
        orderId,
        success: false,
        error: "Đơn chưa có mã vận đơn SPX nên chưa in được nhãn.",
        status: 400,
      } satisfies SpxLabelResult;
    }
    const items = order.items.map((it) => {
      const product = productById.get(it.productId) || productBySku.get(it.sku);
      return {
        name: product?.name || baseProductName(it.productName || it.sku || "Hàng hóa"),
        sku: it.sku || product?.sku || "",
        weightGrams: resolveItemWeightGrams(product, it),
        quantity: Number(it.quantity) || 1,
      };
    });
    const sortCode = await lookupSortCode(trackingCode);
    const printCount = (counts[orderId] || 0) + 1;
    const orderSender = senderForOrder(order);
    const html = await buildLabelHtml(template, {
      trackingCode,
      ...orderSender,
      receiverName: order.receiverName || order.customerName || "",
      receiverPhone: order.receiverPhone || order.customerPhone || "",
      receiverAddress:
        order.fullAddress ||
        order.customerAddress ||
        composeAddress([
          order.shippingAddress,
          order.shippingWard,
          order.shippingDistrict,
          order.shippingProvince,
        ]),
      items,
      sortCode,
      printCount,
    });
    return {
      orderId,
      success: true,
      senderAddressMode,
      senderAddress: orderSender.senderAddress,
      html,
      trackingCode,
      sortCode,
      printCount,
    } satisfies SpxLabelResult;
  });

  const byId = new Map(results.map((r) => [r.orderId, r]));
  return orderIds.map(
    (orderId) =>
      byId.get(orderId) || {
        orderId,
        success: false,
        error: "Không tìm thấy đơn hàng.",
        status: 404,
      }
  );
}

