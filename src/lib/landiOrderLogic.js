// Logic nhan don tu landi Gia vi Kinh Mon (giavikinhmon.vercel.app).
// Gia/tong tien tinh lai phia server theo bang gia anh chot 23/12/2026,
// KHONG tin gia client gui. Ham thuan de test bang node --test.
//
// Bang gia uu dai 1 gio tu lan dau vao landi; het gio moi hu 100g
// +10.000d, moi hu 200g +25.000d. Client gui promoActive (con/h het
// gio tren trinh duyet khach) va server ap dung dung quy tac do.
// Giam gia: tu 5 hu 100g -20.000; tu 4 hu 200g -50.000; tong tren
// 800g -50.000; du 8 loai -50.000. Mot muc cao nhat, khong cong don.
// Phan giam da nam trong gia combo (4 hu/5 hu/du 8) khong tru hai lan
// — khop ham calc() tren landi. Ship: tu 300g mien phi, duoi 300g
// 20.000 (anh chot sang 24/12/2026, truoc la tu 200g).

export const LANDI_PRODUCTS = {
  hanh:  { name: "Bột hành",  keywords: ["hanh"],          price: { 100: 50000, 200: 82000 } },
  toi:   { name: "Bột tỏi",   keywords: ["toi"],           price: { 100: 46000, 200: 78000 } },
  ot:    { name: "Bột ớt",    keywords: ["ot"],            price: { 100: 55000, 200: 88000 } },
  sa:    { name: "Bột sả",    keywords: ["sa"],            price: { 100: 42000, 200: 74000 } },
  nghe:  { name: "Bột nghệ",  keywords: ["nghe"],          price: { 100: 42000, 200: 74000 } },
  gung:  { name: "Bột gừng",  keywords: ["gung"],          price: { 100: 55000, 200: 88000 } },
  rieng: { name: "Bột riềng", keywords: ["rieng", "gieng"], price: { 100: 55000, 200: 88000 } },
  tieu:  { name: "Bột tiêu bắc", keywords: ["tieu"],       price: { 100: 73000, 200: 105000 } },
};

export const LANDI_COMBOS = {
  hanhtoi:   { name: "Combo hành + tỏi",        promo: 96000,  regular: 116000, embeddedOffer: 0,
               jars: [["hanh", 100], ["toi", 100]] },
  hanhtoisa: { name: "Combo hành + tỏi + sả",   promo: 138000, regular: 168000, embeddedOffer: 0,
               jars: [["hanh", 100], ["toi", 100], ["sa", 100]] },
  bepnha5:   { name: "Bộ bếp nhà 5 hũ 100g",    promo: 215000, regular: 265000, embeddedOffer: 20000,
               jars: [["hanh", 100], ["toi", 100], ["sa", 100], ["nghe", 100], ["ot", 100]] },
  giadinh4:  { name: "Bộ gia đình 4 hũ 200g",   promo: 258000, regular: 358000, embeddedOffer: 50000,
               jars: [["hanh", 200], ["toi", 200], ["sa", 200], ["nghe", 200]] },
  du8:       { name: "Bộ đủ 8 loại 100g",       promo: 368000, regular: 448000, embeddedOffer: 50000,
               jars: [["hanh", 100], ["toi", 100], ["ot", 100], ["sa", 100],
                      ["nghe", 100], ["gung", 100], ["rieng", 100], ["tieu", 100]] },
};

export function jarPrice(id, size, promoActive) {
  const base = LANDI_PRODUCTS[id].price[size];
  return base + (promoActive ? 0 : size === 100 ? 10000 : 25000);
}

export function normalizeLandiPhone(raw) {
  let phone = String(raw || "").trim().replace(/[\s.\-()]/g, "");
  if (phone.startsWith("+84")) phone = "0" + phone.slice(3);
  else if (/^84[35789]\d{8}$/.test(phone)) phone = "0" + phone.slice(2);
  return phone;
}

/**
 * Validate + tinh tien don landi.
 * input: { name, phone, address, promoActive, items: [
 *   { type: "jar", id, size, qty } | { type: "combo", key, qty } ] }
 * Tra { ok:false, error } hoac { ok:true, name, phone, address,
 * promoActive, jarLines: [{id,size,qty,unitPrice}], comboNames,
 * grams, jars, subtotal, discount, discountReason, shippingFee,
 * totalAmount }.
 * jarLines da bung combo thanh tung hu (gia le theo trang thai uu
 * dai) de tru ton kho/dong goi; discount gom phan giam trong gia
 * combo + muc giam them, nen total khop dung tong tren landi.
 */
/** @returns {any} */
export function priceLandiOrder(input) {
  const name = typeof input?.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 100) return { ok: false, error: "Họ và tên chưa hợp lệ." };
  const phone = normalizeLandiPhone(input?.phone);
  if (!/^0[35789]\d{8}$/.test(phone)) return { ok: false, error: "Số điện thoại cần đủ 10 số, bắt đầu bằng số 0." };
  const address = typeof input?.address === "string" ? input.address.trim().replace(/\s+/g, " ") : "";
  if (address.length < 8 || address.length > 300) return { ok: false, error: "Địa chỉ nhận hàng chưa đầy đủ." };
  const promoActive = input?.promoActive === true;
  const items = input?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
    return { ok: false, error: "Giỏ hàng trống hoặc không hợp lệ." };
  }

  const jarMap = new Map(); // "id-size" -> {id,size,qty}
  const comboNames = [];
  let comboSubtotal = 0; // tong theo gia combo + hu le (truoc giam them)
  let embeddedOffer = 0;
  let count100 = 0, count200 = 0, grams = 0, jars = 0;
  const types = new Set();

  const addJar = (id, size, qty) => {
    const key = `${id}-${size}`;
    const cur = jarMap.get(key) || { id, size, qty: 0 };
    cur.qty += qty;
    jarMap.set(key, cur);
    types.add(id);
    grams += size * qty;
    jars += qty;
    if (size === 100) count100 += qty; else count200 += qty;
  };

  for (const item of items) {
    if (!item || typeof item !== "object") return { ok: false, error: "Dòng sản phẩm không hợp lệ." };
    const qty = item.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      return { ok: false, error: "Số lượng sản phẩm không hợp lệ." };
    }
    if (item.type === "combo") {
      const combo = LANDI_COMBOS[item.key];
      if (!combo) return { ok: false, error: "Combo không hợp lệ." };
      comboSubtotal += (promoActive ? combo.promo : combo.regular) * qty;
      embeddedOffer += combo.embeddedOffer * qty;
      comboNames.push(qty > 1 ? `${combo.name} × ${qty}` : combo.name);
      for (const [id, size] of combo.jars) addJar(id, size, qty);
    } else if (item.type === "jar") {
      if (!LANDI_PRODUCTS[item.id] || (item.size !== 100 && item.size !== 200)) {
        return { ok: false, error: "Sản phẩm không hợp lệ." };
      }
      comboSubtotal += jarPrice(item.id, item.size, promoActive) * qty;
      addJar(item.id, item.size, qty);
    } else {
      return { ok: false, error: "Dòng sản phẩm không hợp lệ." };
    }
  }
  if (jars === 0 || jars > 200) return { ok: false, error: "Số lượng hũ không hợp lệ." };

  const offers = [];
  if (count100 >= 5) offers.push({ amount: 20000, reason: "mua từ 5 hũ 100g" });
  if (count200 >= 4) offers.push({ amount: 50000, reason: "mua từ 4 hũ 200g" });
  if (grams > 800) offers.push({ amount: 50000, reason: "tổng trên 800g" });
  if (types.size >= 8) offers.push({ amount: 50000, reason: "mua đủ 8 loại" });
  const bestOffer = offers.reduce((m, o) => Math.max(m, o.amount), 0);
  const extraDiscount = Math.max(0, bestOffer - embeddedOffer);
  const reasons = extraDiscount > 0
    ? offers.filter((o) => o.amount === bestOffer).map((o) => o.reason)
    : [];

  const jarLines = [...jarMap.values()].map((l) => ({
    ...l,
    name: LANDI_PRODUCTS[l.id].name,
    unitPrice: jarPrice(l.id, l.size, promoActive),
  }));
  const subtotal = jarLines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  // discount = chenh gia le/combo (embedded) + giam them; total khop landi.
  const discount = subtotal - comboSubtotal + extraDiscount;
  const shippingFee = grams >= 300 ? 0 : 20000;
  const totalAmount = comboSubtotal - extraDiscount + shippingFee;

  return {
    ok: true, name, phone, address, promoActive, jarLines, comboNames,
    grams, jars, types: types.size, subtotal, discount,
    discountReason: reasons.join(" · "), shippingFee, totalAmount,
  };
}

/** Bo dau tieng Viet + thuong hoa de khop ten san pham trong danh muc. */
export function normalizeCatalogText(value) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Chon san pham/bien the trong danh muc OmniCRM cho 1 hu landi.
 * products: [{id,name,sku,weightGrams,isActive,allowNegativeStock,
 *   variants:[{id,name,sku,weightGrams}]}]
 * inventoryRows: [{productId,variantId,availableStock}] o kho cua don.
 * Uu tien: dung tu khoa loai bot + dung khoi luong bien the, co dong
 * ton kho va du ton. Tra {product, variant} hoac null.
 */
/** @returns {any} */
export function matchCatalogJar(products, inventoryRows, jar) {
  const keywords = LANDI_PRODUCTS[jar.id].keywords;
  let best = null;
  for (const product of products || []) {
    if (product.isActive === false) continue;
    const nameTokens = normalizeCatalogText(product.name).split(" ");
    const skuText = normalizeCatalogText(product.sku);
    if (!keywords.some((k) => nameTokens.includes(k) || skuText.split(" ").includes(k))) continue;
    const candidates = [];
    for (const variant of product.variants || []) {
      if (Number(variant.weightGrams) === jar.size) candidates.push({ product, variant });
    }
    if (candidates.length === 0 && Number(product.weightGrams) === jar.size) {
      candidates.push({ product, variant: null });
    }
    for (const cand of candidates) {
      const row = (inventoryRows || []).find(
        (r) => r.productId === product.id && (r.variantId ?? null) === (cand.variant?.id ?? null)
      );
      let score = 0;
      if (cand.variant) score += 4;
      if (row) score += 4;
      if (row && (row.availableStock ?? 0) >= jar.qty) score += 4;
      if (product.allowNegativeStock) score += 1;
      if (nameTokens.includes("bot")) score += 1;
      if (!best || score > best.score) best = { ...cand, score };
    }
  }
  return best ? { product: best.product, variant: best.variant } : null;
}
