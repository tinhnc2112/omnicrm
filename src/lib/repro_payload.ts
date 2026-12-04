// Reproduce the EXACT SPX create payload for order 0001 (read-only, no SPX call).
import * as fs from "fs";
import * as path from "path";
const APP = "C:\\Users\\tinhn\\Desktop\\FB CRM";
const envPath = path.join(APP, ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
  }
}
import { getPrisma } from "./prisma";
import { resolveCarrierAddress, resolveCarrierPhone } from "./orderShippingValidation";
import { buildWebCreatePayload } from "./spxCookieClient";
import { getSpxConfig } from "./spxConfig";

async function main() {
  const prisma = getPrisma();
  const order = await prisma.order.findFirst({
    where: { code: "0001" },
    include: { items: true },
  });
  if (!order) { console.log("ORDER_NOT_FOUND"); await prisma.$disconnect(); return; }
  const cfg = await getSpxConfig();
  const sender = cfg?.sender;
  console.log("SENDER=" + JSON.stringify(sender));
  // Address resolution (same as route)
  const addrOrder: any = {
    province: (order as any).shippingProvince || "",
    district: (order as any).shippingDistrict || "",
    ward: (order as any).shippingWard || "",
    detailAddress: (order as any).shippingAddress || "",
    customerAddress: (order as any).customerAddress || "",
    fullAddress: (order as any).fullAddress || "",
  };
  const d = resolveCarrierAddress(addrOrder);
  console.log("ADDR=" + JSON.stringify(d));
  const phone = resolveCarrierPhone(order as any);
  console.log("PHONE=" + JSON.stringify(phone));
  // Weight resolution (same logic as route resolveWeightGrams)
  const products = await prisma.product.findMany({ include: { variants: true } });
  let total = 0; let known = false;
  const items = (order.items as any[]).map((it: any) => {
    let w = 0;
    const prod: any = products.find((p: any) => p.id === it.productId || p.sku === it.sku);
    if (prod) {
      w = (prod as any).weightGrams || 0;
      if (!w && Array.isArray((prod as any).variants)) {
        const v = (prod as any).variants.find((x: any) => x.id === it.variantId || x.sku === it.sku);
        if (v?.weightGrams) w = v.weightGrams;
      }
    }
    if (w > 0) { known = true; total += w * (Number(it.quantity) || 1); }
    return { name: it.productName || it.sku || "Hàng hóa", weightGrams: w, price: Number(it.unitPrice || 0), quantity: Number(it.quantity) || 1, variantId: it.variantId, sku: it.sku };
  });
  console.log("ITEMS=" + JSON.stringify(items));
  console.log("TOTALGRAMS=" + total + " KNOWN=" + known);
  if (!d || !sender) { console.log("CANNOT_BUILD_PAYLOAD"); await prisma.$disconnect(); return; }
  const payload = buildWebCreatePayload(
    {
      orderCode: (order as any).code,
      customerName: (order as any).customerName || "Khách Facebook",
      customerPhone: phone,
      deliverState: d.state,
      deliverCity: d.city,
      deliverDistrict: d.district,
      deliverDetail: d.detail,
      deliverInstruction: (order as any).printNote || (order as any).internalNote || undefined,
      items: items.map(({ name, weightGrams, price, quantity }: any) => ({ name, weightGrams, price, quantity })),
      totalWeightGrams: total,
      codAmount: Number((order as any).codAmount || 0),
      isCod: (order as any).paymentMethod === "COD" && Number((order as any).codAmount || 0) > 0,
    } as any,
    sender as any,
    Math.floor(Date.now() / 1000) + 24 * 3600
  );
  console.log("PAYLOAD=" + JSON.stringify({ list: [payload] }, null, 1));
  await prisma.$disconnect();
}
main().catch((e) => { console.error("ERR " + (e?.message || e)); process.exit(1); });
