// Nguon don hang: phan biet don tu landi Gia vi Kinh Mon voi don
// Facebook/Zalo/TikTok (anh yeu cau 24/12/2026: bieu tuong don landi
// phai khac Facebook, cot nguon trong file xuat bao cao tach rieng).
// Ham thuan de test bang node --test (scripts/order-source.test.mjs).
//
// Don landi (POST /api/public/landi-order) co creationSource "landi"
// va the "Landi giavikinhmon", nhung channelId van la kenh Facebook
// mac dinh cua shop (de dung kho/kenh ban) va pageName la
// "Landi giavikinhmon.vercel.app" — vi vay KHONG suy nguon tu
// channelId/pageName truoc, phai nhan dien landi truoc tien.

export const LANDI_SOURCE_LABEL = "Landi giavikinhmon";
export const LANDI_TAG = "Landi giavikinhmon";

/**
 * Don co phai tu landi khong: uu tien creationSource "landi",
 * fallback the "Landi giavikinhmon" cho don da tao (ke ca khi
 * creationSource bi thieu o du lieu cu).
 */
export function isLandiOrder(order) {
  if (!order || typeof order !== "object") return false;
  const source = String(order.creationSource || "").trim().toLowerCase();
  if (source === "landi") return true;
  const tags = Array.isArray(order.tags) ? order.tags : [];
  return tags.some(
    (t) => String(t || "").trim().toLowerCase() === LANDI_TAG.toLowerCase()
  );
}

/**
 * Nhan nguon don cho cot "Nguon don" trong file xuat Excel bao cao:
 * landi -> "Landi giavikinhmon" (tach rieng, khong gop Facebook);
 * Facebook -> "Facebook: <ten Trang>" (giu nguyen nhu truoc);
 * Zalo/TikTok -> dung ten kenh; khong ro nguon thi de trong.
 */
export function orderSourceLabel(order) {
  const o = order || {};
  if (isLandiOrder(o)) return LANDI_SOURCE_LABEL;
  const id = String(o.channelId || "").toLowerCase();
  const name = String(o.channelName || "").toLowerCase();
  if (id.startsWith("zalo") || name.includes("zalo")) return "Zalo";
  if (id.startsWith("tiktok") || id.includes("tiktok") || name.includes("tiktok"))
    return "TikTok";
  const page = o.pageName || o.channelName || "";
  if (id.startsWith("fb_") || page) return page ? `Facebook: ${page}` : "Facebook";
  return o.channelName || "";
}

/**
 * Tong hop so don + tong COD theo nguon cho sheet tong hop trong file
 * xuat: moi nguon mot dong rieng, landi tach khoi Facebook.
 * Tra ve mang { source, orderCount, codTotal } sap xep theo so don
 * giam dan, nguon rong ghi "(khong ro nguon)".
 */
export function summarizeOrdersBySource(orders) {
  const bySource = new Map();
  for (const o of Array.isArray(orders) ? orders : []) {
    const source = orderSourceLabel(o) || "(không rõ nguồn)";
    const row = bySource.get(source) || { source, orderCount: 0, codTotal: 0 };
    row.orderCount += 1;
    row.codTotal += Number(o?.codAmount ?? o?.totalAmount ?? 0) || 0;
    bySource.set(source, row);
  }
  return [...bySource.values()].sort(
    (a, b) => b.orderCount - a.orderCount || a.source.localeCompare(b.source)
  );
}
