// In nhan van don SPX theo mau Pancake (xem src/lib/spxLabelTemplate.ts).
// GET: tra ve HTML nhan da dien du lieu that (ma vach + QR sinh tu ma van
//   don, dia chi nguoi gui tu cau hinh SPX, dia chi nguoi nhan + COD tu don,
//   SORT_CODE tra cuu tu SPX). Khong tao/huy don SPX.
// POST { action: "record-print" }: tang so lan in cua don (goi sau khi in).
import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import QRCode from "qrcode";
import { getOrders, getProducts } from "@/lib/dataStorage";
import { getSpxConfig } from "@/lib/spxConfig";
import { spxCookieTrackOrder, spxCookieGetSortCode } from "@/lib/spxCookieClient";
import {
  SPX_LABEL_TEMPLATE_DEFAULT,
  fillSpxLabelTemplate,
  maskVnPhone,
  escapeHtml,
  type SpxLabelData,
} from "@/lib/spxLabelTemplate";
import { baseProductName } from "@/lib/utils";
import { code128Svg } from "@/lib/code128";

const DATA_DIR = path.join(process.cwd(), "data");
const TEMPLATE_FILE = path.join(DATA_DIR, "spx_label_template.json");
const COUNTS_FILE = path.join(DATA_DIR, "spx_label_print_counts.json");

async function readJsonFile<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function loadTemplate(): Promise<string> {
  const saved = await readJsonFile<{ html?: string }>(TEMPLATE_FILE, {});
  return typeof saved.html === "string" && saved.html.trim()
    ? saved.html
    : SPX_LABEL_TEMPLATE_DEFAULT;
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
 * Can 1 don vi cua mon hang (g) — uu tien: can da luu tren mon, roi BIEN THE
 * da chon (variantId/sku), roi can san pham goc. Khong lay can san pham
 * truoc bien the (san pham nao cung 100g nen bien the 200g se bi tinh nham).
 * Giong resolveItemWeightGrams trong route SPX.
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

/**
 * Bang noi dung hang cho nhan van don — dung mau anh cho:
 *   Noi dung hang (Tong SL san pham: 10)
 *   San pham | KL | SL
 *   HANH | 100 g | 5
 *   TOI  | 100 g | 5
 * Ten mon = ten goc trong kho (khong kem ten bien the). KL = can 1 don vi.
 * Gon trong kho nhan 75mm (cot San pham co dan, KL/SL khong xuong dong).
 */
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

async function buildLabelHtml(input: {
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
}): Promise<string> {
  const template = await loadTemplate();
  // Ma QR: SVG 55x55 (o tren trai, cho logo SPX cu).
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
    // Ma van don in font TO (18px — vua cot ma vach 54mm o kho 75mm,
    // dai ~90% chieu rong ma vach) + khong xuong dong; SORT_CODE nam
    // trong mau, ngay duoi ma van don.
    trackingBarcodeHtml:
      code128Svg(input.trackingCode, { moduleWidth: 1, height: 55 }) +
      // Bao mat (audit 03/12): trackingCode chen THO vao HTML cua nhan
      // (iframe srcdoc cung origin) — phai escape keo gia tri la tu SPX
      // tra ve co chua ky tu HTML thi thanh stored XSS.
      `<div style="font-size:18px;font-weight:700;letter-spacing:0.5px;line-height:1.15;font-family:Arial,Helvetica,sans-serif;text-align:left;white-space:nowrap;">${escapeHtml(input.trackingCode)}</div>`,
    warehouseAddress: input.senderAddress || input.senderName || "",
    warehousePhoneHidden: maskVnPhone(input.senderPhone),
    shippingAddressHidden:
      input.receiverAddress ||
      (input.receiverName ? `${input.receiverName}` : ""),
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

export async function GET(_req: NextRequest, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const orderId = params.orderId;
    let trackingCode = "";
    let receiverName = "";
    let receiverPhone = "";
    let receiverAddress = "";
    let items: { name: string; weightGrams: number; quantity: number }[] = [];
    let sortCode = "";

    if (orderId === "sample") {
      // Xem truoc mau trong Cai dat: du lieu mau, khong dong den don that.
      trackingCode = "SPXVN06394765410C";
      receiverName = "Hội Thương";
      receiverPhone = "0837307375";
      receiverAddress =
        "Số 4/23/23 Hẻm 240 Nguyễn Chí Thanh, Phường Hội Phú, Tỉnh Gia Lai";
      items = [
        { name: "Gừng", weightGrams: 100, quantity: 1 },
        { name: "Tỏi", weightGrams: 100, quantity: 1 },
      ];
      // SORT_CODE mẫu: giá trị hiện tại của mã SPXVN06394765410C theo
      // list_all_order (03/12/2026). Chỉ để xem trước mẫu, không in thật.
      sortCode = "MTA-42-08-NH02";
    } else {
      const orders = await getOrders();
      const order: any = orders.find((o: any) => o.id === orderId);
      if (!order) {
        return NextResponse.json(
          { success: false, error: "Không tìm thấy đơn hàng." },
          { status: 404 }
        );
      }
      trackingCode = (order.carrierTrackingCode || "").trim();
      if (!trackingCode) {
        return NextResponse.json(
          { success: false, error: "Đơn chưa có mã vận đơn SPX nên chưa in được nhãn." },
          { status: 400 }
        );
      }
      receiverName = order.receiverName || order.customerName || "";
      receiverPhone = order.receiverPhone || order.customerPhone || "";
      receiverAddress =
        order.fullAddress ||
        order.customerAddress ||
        composeAddress([
          order.detailAddress,
          order.ward,
          order.district,
          order.province,
        ]);
      // Ten mon hien thi = ten goc TRONG KHO (tra theo productId) — khop
      // tuyet doi voi ten trong kho, ke ca khi don cu luu ten khac chut
      // (vd don luu "Toi" nhung kho doi ten thanh "TOI"). Khong tim thay
      // san pham thi dung ten da luu bo hau to bien the. KL phan giai theo
      // bien the de don cu (chua luu weightGrams) van dung.
      const products = await getProducts().catch(() => []);
      items = (order.items || []).map((it: any) => {
        const prod: any = (products || []).find(
          (p: any) => p.id === it.productId || p.sku === it.sku
        );
        return {
          name: prod?.name || baseProductName(it.productName || it.sku || "Hàng hóa"),
          weightGrams: resolveItemWeightGrams(products, it),
          quantity: Number(it.quantity) || 1,
        };
      });
      // SORT_CODE: tra cuu SPX (chi doc). Loi thi de trong, van in duoc nhan.
      // get_order_info KHONG bao gio tra sort_code_info (da kiem chung
      // 03/12/2026) — lay du phong tu list_all_order.
      try {
        const info = await spxCookieTrackOrder(trackingCode);
        const sci = (info as any)?.raw?.sort_code_info || {};
        sortCode = sci.r_first_sort_code || sci.r_third_sort_code || "";
        if (!sortCode) sortCode = await spxCookieGetSortCode(trackingCode);
      } catch {
        sortCode = "";
      }
    }

    // Dia chi nguoi gui tu cau hinh SPX (Neon).
    let senderName = "";
    let senderPhone = "";
    let senderAddress = "";
    try {
      const cfg = await getSpxConfig();
      const s = cfg?.sender;
      if (s) {
        senderName = s.name || "";
        senderPhone = s.phone || "";
        senderAddress = composeAddress([
          s.detailAddress,
          s.district,
          s.city,
          s.state,
        ]);
      }
    } catch {
      // Khong co cau hinh nguoi gui thi van in nhan, de trong dia chi gui.
    }
    if (orderId === "sample" && !senderAddress) {
      senderName = "Gia Vị Kinh Môn";
      senderPhone = "0702287597";
      senderAddress = "An Thượng, Xã Nam Chính, Huyện Nam Sách, Thành phố Hải Phòng";
    }

    const counts = await readJsonFile<Record<string, number>>(COUNTS_FILE, {});
    const printCount = (counts[orderId] || 0) + 1;
    const html = await buildLabelHtml({
      trackingCode,
      senderName,
      senderPhone,
      senderAddress,
      receiverName,
      receiverPhone,
      receiverAddress,
      items,
      sortCode,
      printCount,
    });
    return NextResponse.json({
      success: true,
      html,
      trackingCode,
      sortCode,
      printCount,
    });
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message || "Không tạo được nhãn vận đơn." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action !== "record-print") {
      return NextResponse.json(
        { success: false, error: "Thao tác không hỗ trợ." },
        { status: 400 }
      );
    }
    const orderId = params.orderId;
    if (!orderId || orderId === "sample") {
      return NextResponse.json({ success: true, printCount: 1 });
    }
    const counts = await readJsonFile<Record<string, number>>(COUNTS_FILE, {});
    counts[orderId] = (counts[orderId] || 0) + 1;
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(COUNTS_FILE, JSON.stringify(counts, null, 2), "utf8");
    return NextResponse.json({ success: true, printCount: counts[orderId] });
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message || "Không lưu được số lần in." },
      { status: 500 }
    );
  }
}
