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
  type LabelOrderRow,
  type LabelProductRow,
} from "./dataStorage";
import { getSpxConfig } from "./spxConfig";
import { spxCookieTrackOrder, spxCookieGetSortCode } from "./spxCookieClient";
import {
  SPX_LABEL_TEMPLATE_DEFAULT,
  fillSpxLabelTemplate,
  maskVnPhone,
  escapeHtml,
  type SpxLabelData,
} from "./spxLabelTemplate";
import {
  getLabelPrintCounts,
  loadSpxLabelTemplate,
  recordLabelPrints,
} from "./spxLabelStorage";
import { baseProductName } from "./utils";
import { code128Svg } from "./code128";

export interface SpxLabelResult {
  orderId: string;
  success: boolean;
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

/** Tang so lan in cho cac don (moi don +1) trong Neon. */
export async function recordPrintCounts(
  orderIds: string[]
): Promise<Record<string, number>> {
  return recordLabelPrints(orderIds);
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
  items: { name: string; weightGrams: number; quantity: number }[]
): string {
  const rows = items
    .map(
      (it) =>
        `<tr>` +
        `<td style="text-align:left;padding:1px 4px 1px 0;word-break:break-word;">${escapeHtml(baseProductName(it.name))}</td>` +
        `<td style="text-align:center;padding:1px 4px;white-space:nowrap;">${it.weightGrams > 0 ? `${it.weightGrams} g` : ""}</td>` +
        `<td style="text-align:right;padding:1px 0 1px 4px;white-space:nowrap;">${it.quantity}</td>` +
        `</tr>`
    )
    .join("");
  return (
    `<table style="width:100%;border-collapse:collapse;font-size:11px;font-family:verdana,arial,sans-serif;">` +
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
  items: { name: string; weightGrams: number; quantity: number }[];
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
    warehouseAddress: input.senderAddress || input.senderName || "",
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
    `<style>@page{size:75mm 80mm;margin:0}html,body{margin:0;padding:0;background:#fff}body{width:75mm}</style>` +
    `</head><body>${filled}</body></html>`
  );
}

async function loadSender(): Promise<{
  senderName: string;
  senderPhone: string;
  senderAddress: string;
}> {
  try {
    const cfg = await getSpxConfig();
    const s = cfg?.sender;
    if (s) {
      return {
        senderName: s.name || "",
        senderPhone: s.phone || "",
        senderAddress: composeAddress([s.detailAddress, s.district, s.city, s.state]),
      };
    }
  } catch {
    // Khong co cau hinh nguoi gui thi van in nhan, de trong dia chi gui.
  }
  return { senderName: "", senderPhone: "", senderAddress: "" };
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

const SAMPLE = {
  trackingCode: "SPXVN06394765410C",
  receiverName: "Hội Thương",
  receiverPhone: "0837307375",
  receiverAddress: "Số 4/23/23 Hẻm 240 Nguyễn Chí Thanh, Phường Hội Phú, Tỉnh Gia Lai",
  items: [
    { name: "Gừng", weightGrams: 100, quantity: 1 },
    { name: "Tỏi", weightGrams: 100, quantity: 1 },
  ],
  sortCode: "MTA-42-08-NH02",
};

/**
 * Sinh nhan cho danh sach don, giu dung thu tu dau vao (don trung lap
 * chi sinh 1 lan roi dung lai). Moi phan tu co success/error rieng de
 * in hang loat khong hong ca lo vi 1 don thieu ma van don.
 */
export async function buildSpxLabels(orderIds: string[]): Promise<SpxLabelResult[]> {
  const uniqueIds = [...new Set(orderIds.filter(Boolean))];
  const [template, sender, counts, labelData] = await Promise.all([
    loadTemplate(),
    loadSender(),
    readPrintCounts(uniqueIds),
    getOrdersForLabels(uniqueIds.filter((id) => id !== "sample")),
  ]);
  const orderById = new Map(labelData.orders.map((o) => [o.id, o]));
  const productById = new Map(labelData.products.map((p) => [p.id, p]));
  const productBySku = new Map(labelData.products.map((p) => [p.sku, p]));

  const results = await mapWithConcurrency(uniqueIds, 5, async (orderId) => {
    if (orderId === "sample") {
      const sampleSender = sender.senderAddress
        ? sender
        : {
            senderName: "Gia Vị Kinh Môn",
            senderPhone: "0702287597",
            senderAddress: "An Thượng, Xã Nam Chính, Huyện Nam Sách, Thành phố Hải Phòng",
          };
      const html = await buildLabelHtml(template, {
        ...SAMPLE,
        ...sampleSender,
        printCount: (counts[orderId] || 0) + 1,
      });
      return {
        orderId,
        success: true,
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
        weightGrams: resolveItemWeightGrams(product, it),
        quantity: Number(it.quantity) || 1,
      };
    });
    const sortCode = await lookupSortCode(trackingCode);
    const printCount = (counts[orderId] || 0) + 1;
    const html = await buildLabelHtml(template, {
      trackingCode,
      ...sender,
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
