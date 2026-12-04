// Import 1 lần: JSON OmniCRM -> Neon (Postgres) qua Prisma.
// ============================================================
// CHẠY: node import-once.cjs --sources <thư-mục-chứa-JSON> [--dry-run] [--reset]
//   --sources: thư mục chứa real_messages_store.json + data/*.json
//              (mặc định: thư mục hiện tại). Khi chạy thật, chạy trong
//              thư mục gốc app (nơi có các file JSON + facebook_webhook_config.json).
//   --config:  đường dẫn facebook_webhook_config.json (mặc định: <sources>/../facebook_webhook_config.json
//              nếu --sources trỏ tới thư mục data, ngược lại <sources>/facebook_webhook_config.json).
//              Chỉ dùng để lấy Page Access Token theo pageId -> Channel.accessToken.
//              KHÔNG BAO GIỜ in token ra log.
//   --dry-run: chỉ đọc + đối chiếu + in báo cáo, KHÔNG ghi DB.
//   --reset:   xóa sạch các bảng đích trước khi import (thứ tự an toàn FK).
//              Mặc định KHÔNG reset: import chạy lại an toàn (upsert theo khóa
//              tự nhiên, createMany skipDuplicates).
//   --db:      bắt buộc có DATABASE_URL + @prisma/client đã generate thì mới
//              ghi thật. Không có thì chỉ chạy được --dry-run.
//
// QUY TẮC ÁNH XẠ (đã kiểm chứng trên dữ liệu thật 02/12/2026):
//  - Giữ nguyên id JSON làm khóa chính (fb_conv_..., fb_cust_..., ...).
//  - Message.timestamp / Conversation.lastMessageTime trong JSON chỉ là
//    chuỗi giờ hiển thị "HH:MM" (có cả "Hôm qua") — KHÔNG phải thời gian
//    thật. Import tổng hợp createdAt: tin trong 1 hội thoại xếp theo thứ
//    tự gốc, cách nhau 1 giây, kết thúc tại updatedAt (ISO) của hội thoại.
//    Kèm cột Message.seq giữ đúng thứ tự. Thời gian thật chỉ có từ lúc
//    chạy trên Neon (Worker/Graph trả timestamp thật).
//  - Customer.phone: "" -> NULL (1003 khách); 1 SĐT trùng -> giữ khách
//    đầu tiên, các khách sau set NULL (có log). fbGlobalUid trùng (1) tương tự.
//  - Kênh lạ trong hội thoại (3 pageId, 750 hội thoại) không có trong
//    channels.json -> tạo Channel placeholder (isConnected=false).
//  - Đơn dùng kho wh_default, sản phẩm dùng kho wh_kinh_mon (cả 2 đều
//    không có trong warehouses.json) -> map về kho mặc định (isDefault).
//  - Đơn trỏ customerId không có trong kho khách (10/13) -> tạo Customer
//    placeholder từ snapshot trong đơn (tên/SĐT), totalOrders/totalSpent
//    tính từ đơn.
//  - Chi tiết đơn trỏ productId/sku không còn trong products.json
//    (13/17 sai productId, 17/17 sai sku) -> tạo Product placeholder
//    (isActive=false, category "Đã xóa/không còn"); variantId không tồn
//    tại -> set NULL.
//  - Tồn kho: 1 dòng ProductInventory cho mỗi (kho, sản phẩm, biến thể),
//    physicalStock = availableStock = variant.stock. Sản phẩm không có
//    biến thể: 1 dòng variantId NULL lấy stock cấp sản phẩm.
//  - Order.subtotal không có trong JSON -> tính = totalAmount - shippingFee
//    + discount. Tỉnh/quận/phường không có -> "" (chỉ có customerAddress).
//  - Message.detectedAddress trong JSON là object -> lưu JSON.stringify.
//  - Tag chỉ có 2 id (tag-1 "Khách Mới", tag-2 "Có SĐT") theo DEFAULT_TAGS
//    trong src/stores/useCrmStore.ts; seed đúng 2 tag này.
//  - QuickReply, PostState, AppConfig, AllowedAccount: model mới, seed
//    từ JSON (quick_replies) / config (AppConfig, AllowedAccount).
//  - KHÔNG import secret: Verify Token / PULL_SECRET / App Secret /
//    Resend key / AUTH_SESSION_SECRET ở biến môi trường, không vào DB.
//    Page Access Token vào Channel.accessToken (đọc từ config lúc import).
"use strict";

const fs = require("fs");
const path = require("path");

// ---------------------------------------------------------------------------
// Hàm thuần (không cần DB) — dùng được cho test
// ---------------------------------------------------------------------------

// ISO thật ("2026-12-02T...") -> Date; chuỗi giờ hiển thị "HH:MM"/"Hôm qua" -> null.
function parseIso(v) {
  if (typeof v !== "string" || !v.includes("T")) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

// Số ms epoch (number hoặc chuỗi số) -> Date; còn lại -> null.
function parseEpochMs(v) {
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v);
  if (typeof v === "string" && /^\d{10,13}$/.test(v)) return new Date(Number(v));
  return null;
}

function parseAnyTime(v) {
  return parseIso(v) || parseEpochMs(v);
}

// "" / chỉ khoảng trắng -> null; còn lại trim.
function normalizePhone(p) {
  if (typeof p !== "string") return null;
  const t = p.trim();
  return t === "" ? null : t;
}

function mapChannelType(platform) {
  if (platform === "ZALO") return "ZALO_PERSONAL";
  return "FACEBOOK_PAGE"; // FACEBOOK (mặc định)
}

const ORDER_STATUSES = new Set([
  "NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "WAITING_SHIPPER",
  "SHIPPED", "DELIVERED", "PAID", "RETURNING", "EXCHANGING",
  "PARTIAL_RETURN", "RETURNED", "CANCELLED",
]);
function mapOrderStatus(s, warn) {
  if (ORDER_STATUSES.has(s)) return s;
  warn(`order status lạ "${s}" -> NEW`);
  return "NEW";
}

const SENDER_TYPES = new Set(["CUSTOMER", "AGENT", "BOT", "SYSTEM"]);
function mapSenderType(s) {
  return SENDER_TYPES.has(s) ? s : "CUSTOMER";
}

// Tag gốc trong app (src/stores/useCrmStore.ts DEFAULT_TAGS).
const DEFAULT_TAGS = [
  { id: "tag-1", name: "Khách Mới", color: "#3b82f6" },
  { id: "tag-2", name: "Có SĐT", color: "#f59e0b" },
];

// ---------------------------------------------------------------------------
// Đọc nguồn
// ---------------------------------------------------------------------------
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function loadSources(sourcesDir, configPath) {
  const dataDir = path.join(sourcesDir, "data");
  const has = (p) => fs.existsSync(p);
  const storePath = path.join(sourcesDir, "real_messages_store.json");
  if (!has(storePath)) throw new Error(`không thấy ${storePath}`);
  const store = readJson(storePath);
  const readData = (name, fallback) => {
    const p = path.join(dataDir, name);
    return has(p) ? readJson(p) : fallback;
  };
  // Config chỉ để lấy Page Access Token theo pageId. Không log token.
  let fbConfig = {};
  const cfgCandidates = [
    configPath,
    path.join(sourcesDir, "facebook_webhook_config.json"),
    path.join(sourcesDir, "..", "facebook_webhook_config.json"),
  ].filter(Boolean);
  for (const c of cfgCandidates) {
    if (c && has(c)) { fbConfig = readJson(c); break; }
  }
  const configFound = Object.keys(fbConfig).length > 0;
  const pageTokens = new Map();
  for (const p of fbConfig.connectedPages || []) {
    if (p.pageId && p.pageAccessToken) pageTokens.set(String(p.pageId), p.pageAccessToken);
  }
  if (fbConfig.pageId && fbConfig.pageAccessToken) pageTokens.set(String(fbConfig.pageId), fbConfig.pageAccessToken);
  return {
    store,
    orders: readData("orders.json", []),
    products: readData("products.json", []),
    channels: readData("channels.json", []),
    warehouses: readData("warehouses.json", []),
    quickReplies: readData("quick_replies.json", []),
    postStates: readData("post_states.json", {}),
    fbConfig,
    pageTokens,
    configFound,
  };
}

// ---------------------------------------------------------------------------
// buildPlan: JSON -> các dòng sẽ ghi + báo cáo đối chiếu (không chạm DB)
// ---------------------------------------------------------------------------
function buildPlan(src) {
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const counts = {};
  const count = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };

  const { store, orders, products, channels, warehouses, quickReplies, postStates, fbConfig } = src;
  const now = new Date();
  const fallbackTime = parseIso(store.lastSyncedAt) || now;
  if (!src.configFound) {
    warn("không thấy facebook_webhook_config.json — Channel.accessToken để trống, AppConfig không seed được (khi import thật, chạy trong thư mục gốc app hoặc dùng --config)");
  }

  // --- Kho: tìm kho mặc định để map các id lạ về ---
  const whById = new Map((warehouses || []).map((w) => [w.id, w]));
  const defaultWh = (warehouses || []).find((w) => w.isDefault) || warehouses[0] || null;
  const defaultWhId = defaultWh ? defaultWh.id : "wh_default";
  function remapWarehouse(id, where) {
    if (!id) return defaultWhId;
    if (whById.has(id)) return id;
    warn(`${where}: warehouseId lạ "${id}" -> map về kho mặc định ${defaultWhId}`);
    return defaultWhId;
  }

  // --- Warehouses ---
  const warehouseRows = (warehouses || []).map((w) => ({
    id: w.id, name: w.name, code: w.code, phone: w.phone || "",
    province: w.province || "", district: w.district || "", ward: w.ward || "",
    detailAddress: w.address || "", isDefault: !!w.isDefault, isActive: true,
  }));
  count("warehouses", warehouseRows.length);

  // --- Channels (kênh trong channels.json + placeholder cho kênh lạ) ---
  const channelRows = [];
  const channelIds = new Set();
  for (const c of channels || []) {
    channelRows.push({
      id: c.id, type: mapChannelType(c.platform), name: c.name,
      externalId: String(c.externalId || c.id), avatar: c.avatar || "",
      accessToken: src.pageTokens.get(String(c.externalId)) || "",
      isConnected: c.isConnected !== false, isCombined: !!c.isCombined,
      defaultWarehouseId: c.defaultWarehouseId || null,
    });
    channelIds.add(c.id);
  }
  count("channels", channelRows.length);
  const convChannelIds = [...new Set((store.conversations || []).map((c) => c.channelId))];
  const orphanChannels = [];
  for (const chId of convChannelIds) {
    if (!channelIds.has(chId)) {
      const pageId = String(chId).replace(/^fb_/, "");
      channelRows.push({
        id: chId, type: "FACEBOOK_PAGE", name: `Trang ${pageId}`,
        externalId: pageId, avatar: "", accessToken: src.pageTokens.get(pageId) || "",
        isConnected: false, isCombined: false, defaultWarehouseId: null,
      });
      channelIds.add(chId);
      orphanChannels.push(chId);
      count("channels_orphan_placeholder");
    }
  }
  if (orphanChannels.length) warn(`kênh lạ trong hội thoại (không có trong channels.json): ${orphanChannels.join(", ")} -> tạo Channel placeholder isConnected=false`);

  // --- Tags ---
  const tagRows = DEFAULT_TAGS.map((t) => ({ id: t.id, name: t.name, color: t.color }));
  count("tags", tagRows.length);

  // --- Customers (kho khách + placeholder cho đơn) ---
  const customerRows = [];
  const customerIds = new Set();
  const seenPhones = new Map(); // phone -> customerId giữ lại
  const seenUids = new Map(); // fbGlobalUid -> customerId giữ lại
  const custConvTime = new Map(); // customerId -> [minUpdatedAt, maxUpdatedAt]
  for (const c of store.conversations || []) {
    const t = parseIso(c.updatedAt) || fallbackTime;
    const cur = custConvTime.get(c.customerId);
    if (!cur) custConvTime.set(c.customerId, [t, t]);
    else { if (t < cur[0]) cur[0] = t; if (t > cur[1]) cur[1] = t; }
  }
  for (const [id, c] of Object.entries(store.customers || {})) {
    let phone = normalizePhone(c.phone);
    if (phone) {
      if (seenPhones.has(phone)) { warn(`SĐT trùng: khách ${id} bị set phone NULL (giữ cho ${seenPhones.get(phone)})`); phone = null; count("customers_phone_nulled_dup"); }
      else seenPhones.set(phone, id);
    }
    let fbGlobalUid = c.fbGlobalUid || null;
    if (fbGlobalUid) {
      if (seenUids.has(fbGlobalUid)) { warn(`fbGlobalUid trùng: khách ${id} bị set NULL (giữ cho ${seenUids.get(fbGlobalUid)})`); fbGlobalUid = null; count("customers_uid_nulled_dup"); }
      else seenUids.set(fbGlobalUid, id);
    }
    const times = custConvTime.get(id);
    customerRows.push({
      id, name: c.name || "Khách", phone,
      secondaryPhone: c.secondaryPhone || null,
      networkCarrier: c.networkCarrier || null, carrier: c.carrier || null,
      email: c.email || null, avatar: c.avatar || "",
      gender: c.gender || null, dob: parseAnyTime(c.dob),
      province: c.province || "", district: c.district || "", ward: c.ward || "",
      detailAddress: c.detailAddress || "", fullAddress: c.fullAddress || null,
      totalOrders: c.totalOrders || 0, totalSpent: c.totalSpent || 0,
      returnRate: c.returnRate || 0, isBlacklisted: !!c.isBlacklisted,
      badReportReason: c.badReportReason || null,
      fbUserPsid: c.fbUserPsid || null, fbGlobalUid,
      fbProfileUrl: c.fbProfileUrl || null, fbThreadUrl: c.fbThreadUrl || null,
      zaloUserId: c.zaloUserId || null, notes: c.notes || null,
      createdAt: times ? times[0] : now, updatedAt: times ? times[1] : now,
    });
    customerIds.add(id);
  }
  count("customers", customerRows.length);

  // Placeholder customers cho đơn trỏ tới khách không có trong kho
  const placeholderCustomers = [];
  const orderTotals = new Map(); // customerId -> {n, sum}
  for (const o of orders || []) {
    const t = orderTotals.get(o.customerId) || { n: 0, sum: 0 };
    t.n += 1; t.sum += Number(o.totalAmount) || 0;
    orderTotals.set(o.customerId, t);
  }
  for (const o of orders || []) {
    if (!customerIds.has(o.customerId)) {
      const t = orderTotals.get(o.customerId);
      placeholderCustomers.push({
        id: o.customerId, name: o.customerName || "Khách",
        phone: normalizePhone(o.customerPhone),
        secondaryPhone: null, networkCarrier: null, carrier: null,
        email: o.customerEmail || null, avatar: o.customerAvatar || "",
        gender: o.customerGender || null, dob: parseAnyTime(o.customerDob),
        province: o.province || "", district: o.district || "", ward: o.ward || "",
        detailAddress: o.detailAddress || "", fullAddress: o.fullAddress || o.customerAddress || null,
        totalOrders: t.n, totalSpent: t.sum, returnRate: 0, isBlacklisted: false,
        badReportReason: null, fbUserPsid: null, fbGlobalUid: null,
        fbProfileUrl: null, fbThreadUrl: null, zaloUserId: null,
        notes: "Tạo từ đơn hàng (không có trong kho Facebook)",
        createdAt: parseIso(o.createdAt) || now, updatedAt: parseIso(o.updatedAt) || now,
      });
      customerIds.add(o.customerId);
      count("customers_placeholder_from_orders");
    }
  }
  customerRows.push(...placeholderCustomers);

  // --- Products + Variants + Inventory ---
  const productRows = [];
  const variantRows = [];
  const inventoryRows = [];
  const productIds = new Set();
  const variantIds = new Set();
  for (const p of products || []) {
    const whId = remapWarehouse(p.warehouseId, `sản phẩm ${p.sku || p.id}`);
    productRows.push({
      id: p.id, sku: p.sku, barcode: p.barcode || null, name: p.name,
      category: p.category || null, description: p.description || null,
      unit: p.unit || "Hộp", weightGrams: p.weightGrams || 0,
      costPrice: p.costPrice ?? 0, salePrice: p.basePrice ?? 0,
      isCombo: !!p.isCombo, comboItems: p.comboItems || null,
      imageUrl: p.image || null, isActive: p.status !== "INACTIVE",
      allowNegativeStock: !!p.allowNegativeStock, minStockAlert: p.minStockAlert ?? null,
      shippingStock: p.shippingStock || 0,
      createdAt: parseIso(p.createdAt) || now, updatedAt: now,
    });
    productIds.add(p.id);
    const variants = p.variants || [];
    for (const v of variants) {
      variantRows.push({
        id: v.id, productId: p.id, sku: v.sku, name: v.name,
        salePrice: v.price ?? 0, costPrice: v.costPrice ?? 0,
        weightGrams: v.weightGrams || 0,
      });
      variantIds.add(v.id);
      inventoryRows.push({
        warehouseId: whId, productId: p.id, variantId: v.id,
        physicalStock: v.stock || 0, availableStock: v.stock || 0,
      });
    }
    if (variants.length === 0) {
      inventoryRows.push({
        warehouseId: whId, productId: p.id, variantId: null,
        physicalStock: p.physicalStock || 0, availableStock: p.availableStock || 0,
      });
    }
  }
  count("products", productRows.length);
  count("product_variants", variantRows.length);
  count("product_inventories", inventoryRows.length);
  // Cảnh báo khi tổng stock biến thể lệch stock cấp sản phẩm
  for (const p of products || []) {
    const sum = (p.variants || []).reduce((a, v) => a + (v.stock || 0), 0);
    if ((p.variants || []).length > 0 && sum !== (p.availableStock ?? 0)) {
      warn(`sản phẩm ${p.sku}: tổng stock biến thể (${sum}) lệch availableStock (${p.availableStock}) — import dùng stock biến thể`);
      count("products_stock_mismatch");
    }
  }
  // Placeholder products cho chi tiết đơn trỏ sản phẩm không còn
  const placeholderProducts = [];
  const productBySku = new Map((products || []).map((p) => [p.sku, p]));
  for (const o of orders || []) {
    for (const it of o.items || []) {
      if (!productIds.has(it.productId) && !placeholderProducts.some((pp) => pp.id === it.productId)) {
        placeholderProducts.push({
          id: it.productId, sku: it.sku, barcode: null, name: it.productName || it.sku,
          category: "Đã xóa/không còn", description: null, unit: "Hộp",
          weightGrams: it.weightGrams || 0, costPrice: 0, salePrice: it.unitPrice || 0,
          isCombo: false, comboItems: null, imageUrl: null, isActive: false,
          allowNegativeStock: false, minStockAlert: null, shippingStock: 0,
          createdAt: now, updatedAt: now,
        });
        productIds.add(it.productId);
        count("products_placeholder_from_orders");
        warn(`chi tiết đơn ${o.orderCode || o.id}: productId ${it.productId} không còn trong products.json -> tạo Product placeholder isActive=false`);
      }
    }
  }
  productRows.push(...placeholderProducts);

  // --- Conversations + ConversationTag + Messages ---
  const convRows = [];
  const convTagRows = [];
  const messageRows = [];
  let synthesizedMsgTime = 0;
  const convTimeById = new Map();
  for (const c of store.conversations || []) {
    const updatedAt = parseIso(c.updatedAt) || fallbackTime;
    const lastMessageAt = updatedAt; // lastMessageTime trong JSON chỉ là "HH:MM" hiển thị
    convTimeById.set(c.id, { updatedAt, lastMessageAt });
    convRows.push({
      id: c.id, channelId: c.channelId, customerId: c.customerId,
      assignedUserId: null, assignedToName: c.assignedTo || null,
      status: ["OPEN", "RESOLVED", "SNOOZED"].includes(c.status) ? c.status : "OPEN",
      snippet: c.snippet || null, lastMessageAt, unreadCount: c.unreadCount || 0,
      hasPhone: !!c.hasPhone, hasOrder: !!c.hasOrder,
      adOrPostId: (c.adInfo && c.adInfo.id) || null,
      adOrPostUrl: (c.adInfo && c.adInfo.url) || null,
      isAiAgentActive: !!c.isAiActive,
      lastReadAt: parseEpochMs(c.lastReadAt),
      lastAgentMessageAt: parseEpochMs(c.lastAgentMessageAt),
      lastMessageSenderType: c.lastMessageSenderType && SENDER_TYPES.has(c.lastMessageSenderType) ? c.lastMessageSenderType : null,
      createdAt: updatedAt, updatedAt,
    });
    for (const tagId of c.tagIds || []) {
      if (DEFAULT_TAGS.some((t) => t.id === tagId)) convTagRows.push({ conversationId: c.id, tagId });
      else warn(`hội thoại ${c.id}: tagId lạ "${tagId}" (không có trong DEFAULT_TAGS) -> bỏ qua`);
    }
  }
  count("conversations", convRows.length);
  count("conversation_tags", convTagRows.length);
  for (const [convId, list] of Object.entries(store.messages || {})) {
    const anchor = convTimeById.get(convId);
    if (!anchor) { warn(`tin của hội thoại ${convId} không có trong conversations -> bỏ qua (${(list || []).length} tin)`); count("messages_skipped_no_conv", (list || []).length); continue; }
    const arr = list || [];
    arr.forEach((m, i) => {
      const real = parseAnyTime(m.timestamp);
      let createdAt;
      if (real) createdAt = real;
      else { createdAt = new Date(anchor.lastMessageAt.getTime() - (arr.length - 1 - i) * 1000); synthesizedMsgTime++; }
      messageRows.push({
        id: m.id, conversationId: convId, senderType: mapSenderType(m.senderType),
        senderName: m.senderName || null, content: m.content || "",
        attachments: (m.attachments && m.attachments.length) ? m.attachments : null,
        reactions: (m.reactions && m.reactions.length) ? m.reactions : null,
        seq: i, isPhoneDetected: (m.detectedPhones || []).length > 0,
        detectedPhones: m.detectedPhones || [],
        detectedAddress: m.detectedAddress ? (typeof m.detectedAddress === "string" ? m.detectedAddress : JSON.stringify(m.detectedAddress)) : null,
        externalMsgId: m.id, isRead: false, createdAt,
      });
    });
  }
  count("messages", messageRows.length);
  count("messages_createdAt_synthesized", synthesizedMsgTime);
  if (synthesizedMsgTime) warn(`${synthesizedMsgTime}/${messageRows.length} tin nhắn có createdAt TỔNG HỢP (timestamp gốc chỉ là "HH:MM") — thứ tự giữ đúng nhờ seq, giờ thật chỉ có từ Worker/Graph sau migration`);

  // --- Orders + OrderItems ---
  const orderRows = [];
  const orderItemRows = [];
  for (const o of orders || []) {
    const totalAmount = Number(o.totalAmount) || 0;
    const shippingFee = Number(o.shippingFee) || 0;
    const discount = Number(o.discount) || 0;
    orderRows.push({
      id: o.id, code: o.orderCode || o.code || o.id,
      customerId: o.customerId, channelId: o.channelId,
      warehouseId: remapWarehouse(o.warehouseId, `đơn ${o.orderCode || o.id}`),
      assignedSaleId: null, assignedSaleName: o.assignedSale || null,
      status: mapOrderStatus(o.status, warn),
      paymentMethod: o.paymentMethod === "BANK_TRANSFER" ? "BANK_TRANSFER" : "COD",
      isFreeShipping: !!o.isFreeShipping, isPaid: !!o.isPaid,
      subtotal: totalAmount - shippingFee + discount,
      shippingFee, discount, totalAmount,
      codAmount: Number(o.codAmount) || 0,
      customerName: o.customerName || "", customerPhone: o.customerPhone || "",
      shippingProvince: o.province || "", shippingDistrict: o.district || "",
      shippingWard: o.ward || "", shippingAddress: o.detailAddress || o.customerAddress || "",
      fullAddress: o.fullAddress || o.customerAddress || "",
      internalNote: o.internalNote || null, printNote: o.printNote || null,
      carrierProvider: o.carrierProvider || null,
      carrierTrackingCode: o.carrierTrackingCode || null,
      carrierStatus: o.carrierStatus || null, carrierFee: o.carrierFee ?? null,
      carrierNote: o.carrierNote || null, syncedToCarrierAt: parseAnyTime(o.syncedToCarrierAt),
      spxTrackingLink: o.spxTrackingLink || null, spxStatus: o.spxStatus ?? null,
      spxStatusText: o.spxStatusText || null,
      tags: o.tags || [], pageId: o.pageId || null, pageName: o.pageName || null,
      customerAddress: o.customerAddress || null,
      receiverName: o.receiverName || null, receiverPhone: o.receiverPhone || null,
      reconciled: !!o.reconciled, reconciledAt: parseAnyTime(o.reconciledAt),
      createdAt: parseIso(o.createdAt) || now, updatedAt: parseIso(o.updatedAt) || now,
    });
    for (const it of o.items || []) {
      let variantId = it.variantId || null;
      if (variantId && !variantIds.has(variantId)) { warn(`chi tiết đơn ${o.orderCode || o.id}: variantId ${variantId} không tồn tại -> set NULL`); variantId = null; count("order_items_variant_nulled"); }
      orderItemRows.push({
        id: it.id, orderId: o.id, productId: it.productId, variantId,
        productName: it.productName || "", sku: it.sku || "",
        quantity: it.quantity || 1, unitPrice: it.unitPrice || 0,
        discount: it.discount || 0, totalPrice: it.totalPrice || 0,
      });
    }
  }
  count("orders", orderRows.length);
  count("order_items", orderItemRows.length);

  // --- Quick replies ---
  const quickReplyRows = (quickReplies || []).map((q, i) => ({
    shortcut: q.shortcut, content: q.content || "", topic: q.topic || null,
    sortOrder: q.order ?? i,
  }));
  count("quick_replies", quickReplyRows.length);

  // --- Post states (thường chưa có file) ---
  const postStateRows = Object.entries(postStates || {}).map(([postId, s]) => ({
    postId, topic: s.topic || null, ignored: !!s.ignored,
    commentsHiddenAt: parseAnyTime(s.commentsHiddenAt),
  }));
  count("post_states", postStateRows.length);

  // --- AppConfig (không chứa secret) ---
  const appConfigRows = [];
  if (fbConfig.pageId) appConfigRows.push({ key: "default_page_id", value: String(fbConfig.pageId) });
  if (fbConfig.publicDomain) appConfigRows.push({ key: "public_domain", value: fbConfig.publicDomain });
  if (fbConfig.fbWorkerUrl) appConfigRows.push({ key: "fb_worker_url", value: fbConfig.fbWorkerUrl });
  if (fbConfig.fbWorkerLastPulledAt) appConfigRows.push({ key: "fb_worker_last_pulled_at", value: String(fbConfig.fbWorkerLastPulledAt) });
  count("app_config", appConfigRows.length);

  // --- AllowedAccount (seed email trong allowlist; email này có trong kế hoạch, không phải secret) ---
  const allowedRows = [{ email: "giavikinhmon@gmail.com", name: "Chủ shop", isActive: true }];
  count("allowed_accounts", allowedRows.length);

  return {
    rows: {
      warehouseRows, channelRows, tagRows, customerRows, productRows, variantRows,
      inventoryRows, convRows, convTagRows, messageRows, orderRows, orderItemRows,
      quickReplyRows, postStateRows, appConfigRows, allowedRows,
    },
    counts, warnings,
    sourceCounts: {
      conversations: (store.conversations || []).length,
      customers: Object.keys(store.customers || {}).length,
      messages: Object.values(store.messages || {}).reduce((a, l) => a + (l || []).length, 0),
      orders: (orders || []).length,
      products: (products || []).length,
      channels: (channels || []).length,
      warehouses: (warehouses || []).length,
      quickReplies: (quickReplies || []).length,
    },
  };
}

// ---------------------------------------------------------------------------
// importAll: ghi plan vào DB qua client Prisma (hoặc mock cùng interface)
// ---------------------------------------------------------------------------
async function importAll(plan, db, opts = {}) {
  const { rows } = plan;
  const log = opts.log || (() => {});
  const run = async () => {
    if (opts.reset) {
      log("reset: xóa dữ liệu đích...");
      // Thứ tự ngược FK
      for (const m of ["orderItem", "order", "message", "conversationTag", "conversation",
        "productInventory", "productVariant", "product", "customer", "tag",
        "channel", "warehouse", "quickReply", "postState", "appConfig",
        "allowedAccount", "session", "otpCode", "otpSendLog"]) {
        if (db[m] && db[m].deleteMany) await db[m].deleteMany({});
      }
    }
    const upsertMany = async (model, list, whereKey) => {
      for (const r of list) {
        const where = { [whereKey]: r[whereKey] };
        await db[model].upsert({ where, create: r, update: r });
      }
      return { processed: list.length };
    };
    const out = {};
    out.appConfig = await upsertMany("appConfig", rows.appConfigRows, "key");
    out.allowedAccount = await upsertMany("allowedAccount", rows.allowedRows, "email");
    out.warehouse = await upsertMany("warehouse", rows.warehouseRows, "id");
    out.channel = await upsertMany("channel", rows.channelRows, "id");
    out.tag = await upsertMany("tag", rows.tagRows, "id");
    out.customer = await upsertMany("customer", rows.customerRows, "id");
    out.product = await upsertMany("product", rows.productRows, "id");
    out.productVariant = await upsertMany("productVariant", rows.variantRows, "id");
    out.productInventory = await db.productInventory.createMany({ data: rows.inventoryRows, skipDuplicates: true });
    out.conversation = await upsertMany("conversation", rows.convRows, "id");
    out.conversationTag = await db.conversationTag.createMany({ data: rows.convTagRows, skipDuplicates: true });
    out.message = await db.message.createMany({ data: rows.messageRows, skipDuplicates: true });
    out.order = await upsertMany("order", rows.orderRows, "id");
    out.orderItem = await db.orderItem.createMany({ data: rows.orderItemRows, skipDuplicates: true });
    out.quickReply = await upsertMany("quickReply", rows.quickReplyRows, "shortcut");
    out.postState = await upsertMany("postState", rows.postStateRows, "postId");
    return out;
  };
  if (db.$transaction) return db.$transaction(run);
  return run();
}

async function countAll(db) {
  const out = {};
  for (const m of ["warehouse", "channel", "tag", "customer", "product", "productVariant",
    "productInventory", "conversation", "conversationTag", "message", "order", "orderItem",
    "quickReply", "postState", "appConfig", "allowedAccount"]) {
    if (db[m] && db[m].count) out[m] = await db[m].count();
  }
  return out;
}

function printReport(plan, written) {
  console.log("== Đối chiếu nguồn -> đích ==");
  const sc = plan.sourceCounts;
  const c = plan.counts;
  const line = (label, src, dst) => console.log(`  ${label.padEnd(28)} nguồn: ${String(src).padStart(6)}  -> đích: ${String(dst).padStart(6)}`);
  line("hội thoại", sc.conversations, c.conversations || 0);
  line("khách", sc.customers, (c.customers || 0) + (c.customers_placeholder_from_orders || 0));
  line("tin nhắn", sc.messages, c.messages || 0);
  line("đơn", sc.orders, c.orders || 0);
  line("sản phẩm", sc.products, (c.products || 0) + (c.products_placeholder_from_orders || 0));
  line("biến thể", "-", c.product_variants || 0);
  line("tồn kho", "-", c.product_inventories || 0);
  line("kênh", sc.channels, (c.channels || 0) + (c.channels_orphan_placeholder || 0));
  line("kho", sc.warehouses, c.warehouses || 0);
  line("câu trả lời nhanh", sc.quickReplies, c.quick_replies || 0);
  line("trạng thái bài viết", "-", c.post_states || 0);
  line("cấu hình app", "-", c.app_config || 0);
  line("tài khoản được phép", "-", c.allowed_accounts || 0);
  console.log("  ---");
  console.log(`  khách placeholder từ đơn: ${c.customers_placeholder_from_orders || 0}`);
  console.log(`  sản phẩm placeholder từ đơn: ${c.products_placeholder_from_orders || 0}`);
  console.log(`  kênh placeholder (kênh lạ): ${c.channels_orphan_placeholder || 0}`);
  console.log(`  SĐT bị null do trùng: ${c.customers_phone_nulled_dup || 0}`);
  console.log(`  fbGlobalUid bị null do trùng: ${c.customers_uid_nulled_dup || 0}`);
  console.log(`  tin nhắn createdAt tổng hợp: ${c.messages_createdAt_synthesized || 0}`);
  console.log(`  tin bỏ qua (không có hội thoại): ${c.messages_skipped_no_conv || 0}`);
  console.log(`  chi tiết đơn mất variantId: ${c.order_items_variant_nulled || 0}`);
  console.log(`  sản phẩm lệch stock biến thể: ${c.products_stock_mismatch || 0}`);
  if (written) {
    console.log("== Đã ghi (upsert: chạy lại vẫn giữ nguyên số dòng) ==");
    for (const [k, v] of Object.entries(written)) {
      if (v && typeof v === "object" && "count" in v) console.log(`  ${k}: +${v.count} dòng mới (bỏ qua trùng)`);
      else if (v && typeof v === "object") console.log(`  ${k}: xử lý ${v.processed || 0} dòng`);
    }
  }
  if (plan.warnings.length) {
    console.log(`== Cảnh báo (${plan.warnings.length}) ==`);
    for (const w of plan.warnings.slice(0, 40)) console.log("  - " + w);
    if (plan.warnings.length > 40) console.log(`  ... và ${plan.warnings.length - 40} cảnh báo nữa`);
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
async function main() {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? args[i + 1] : null;
  };
  const sourcesDir = get("--sources") || process.cwd();
  const configPath = get("--config") || null;
  const dryRun = args.includes("--dry-run");
  const reset = args.includes("--reset");

  const src = loadSources(sourcesDir, configPath);
  const plan = buildPlan(src);
  if (dryRun) {
    console.log("[dry-run] KHÔNG ghi DB.");
    printReport(plan, null);
    return;
  }
  let PrismaClient;
  try {
    PrismaClient = require("@prisma/client").PrismaClient;
  } catch {
    console.error("LỖI: @prisma/client chưa được cài/generate. Chạy trong thư mục app sau khi `npx prisma generate`, hoặc dùng --dry-run.");
    process.exit(2);
  }
  if (!process.env.DATABASE_URL) {
    console.error("LỖI: thiếu DATABASE_URL. Chạy với DATABASE_URL trỏ tới Neon, hoặc dùng --dry-run.");
    process.exit(2);
  }
  const db = new PrismaClient();
  try {
    const written = await importAll(plan, db, { reset, log: console.log });
    printReport(plan, written);
    const after = await countAll(db);
    console.log("== Đếm trong DB sau import ==");
    for (const [k, v] of Object.entries(after)) console.log(`  ${k}: ${v}`);
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => { console.error("IMPORT LỖI:", e); process.exit(1); });
}

module.exports = { parseIso, parseEpochMs, parseAnyTime, normalizePhone, mapChannelType, mapOrderStatus, mapSenderType, loadSources, buildPlan, importAll, countAll, printReport, DEFAULT_TAGS };
