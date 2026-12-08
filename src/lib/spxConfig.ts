// Cau hinh ket noi SPX Express (Open API doi tac) — GĐ2 Neon (Prisma).
// Chi chay phia server. Secret Key va App Secret KHONG BAO GIO duoc tra
// ve client qua API (xem publicSpxConfig).
// Luu vao bang ShippingCarrierConfig (provider SPX):
//   shopId = Ma User, apiToken = Secret Key, clientId = app-id,
//   settings = { appSecret, payer, sender, useTestHost }.
// HAI cap key khac nhau (theo tai lieu SPX Open API):
// - Ma User + Secret Key (user_id + user_secret trong body): lay trong SPX Admin >
//   Quan ly tai khoan > Ho so Shop. Day la dinh danh cua SHOP.
// - app-id + app-secret (header, dung tinh check-sign): lay o trang quan tri ung dung
//   tren nen tang mo SPX. Day la dinh danh cua APP tich hop (FB CRM).
import { getPrisma } from "./prisma";
import { Prisma } from "@prisma/client";
import {
  missingWarehouseSenderFields,
  senderFromWarehouse,
  type WarehouseSender,
} from "./warehouseSender";

export interface SpxSenderInfo {
  name: string;
  phone: string;
  state: string; // tỉnh
  city: string; // quận/huyện
  district: string; // phường/xã
  detailAddress: string; // số nhà, đường
}

export interface SpxCarrierConfig {
  userCode: string;
  secretKey: string;
  appId: string;
  appSecret: string;
  payer: "SHOP" | "CUSTOMER";
  sender?: SpxSenderInfo;
  useTestHost?: boolean;
  updatedAt?: string;
}

function senderIdentityOnly(sender: any): SpxSenderInfo | undefined {
  if (!sender) return undefined;
  // Dia chi trong settings.sender la cau hinh cu. Nguon su that hien tai
  // la Warehouse cua don/kho mac dinh, nen chi giu ten + SDT nguoi gui.
  return {
    name: String(sender.name || "").trim(),
    phone: String(sender.phone || "").trim(),
    state: "",
    city: "",
    district: "",
    detailAddress: "",
  };
}

function toSpxConfig(row: any): SpxCarrierConfig | null {
  if (!row) return null;
  const settings = (row.settings || {}) as any;
  // Duong cookie tam thoi chi can nguoi gui (ten/SDT) + dia chi kho,
  // khong can key chinh thuc — nen hang chi co sender van doc duoc.
  if (!row.shopId && !row.apiToken && !settings.sender) return null;
  return {
    userCode: row.shopId || "",
    secretKey: row.apiToken || "",
    appId: row.clientId || "",
    appSecret: settings.appSecret || "",
    payer: settings.payer === "SHOP" ? "SHOP" : "CUSTOMER",
    sender: senderIdentityOnly(settings.sender),
    useTestHost: !!settings.useTestHost,
    updatedAt: row.updatedAt
      ? row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : String(row.updatedAt)
      : undefined,
  };
}

export async function getSpxConfig(): Promise<SpxCarrierConfig | null> {
  const prisma = getPrisma();
  const row = await prisma.shippingCarrierConfig.findUnique({
    where: { provider: "SPX" },
  });
  return toSpxConfig(row);
}

export async function saveSpxConfig(
  patch: Partial<SpxCarrierConfig>
): Promise<SpxCarrierConfig | null> {
  const prisma = getPrisma();
  const current = await getSpxConfig();
  const updated: SpxCarrierConfig = {
    userCode: (patch.userCode ?? current?.userCode ?? "").trim(),
    // Secret Key / App Secret de trong nghia la giu lai key cu (khong ghi de bang rong).
    secretKey: patch.secretKey ? patch.secretKey.trim() : (current?.secretKey ?? ""),
    appId: (patch.appId ?? current?.appId ?? "").trim(),
    appSecret: patch.appSecret ? patch.appSecret.trim() : (current?.appSecret ?? ""),
    payer: patch.payer ?? current?.payer ?? "CUSTOMER",
    sender: senderIdentityOnly(patch.sender ?? current?.sender),
    useTestHost: patch.useTestHost ?? current?.useTestHost ?? false,
    updatedAt: new Date().toISOString(),
  };
  if (!updated.userCode && !updated.secretKey && !updated.sender) return null;
  await prisma.shippingCarrierConfig.upsert({
    where: { provider: "SPX" },
    create: {
      provider: "SPX",
      name: "SPX Express",
      apiToken: updated.secretKey,
      shopId: updated.userCode,
      clientId: updated.appId,
      isActive: true,
      isSandbox: !!updated.useTestHost,
      settings: {
        appSecret: updated.appSecret,
        payer: updated.payer,
        sender: updated.sender ? { ...updated.sender } : null,
        useTestHost: !!updated.useTestHost,
      } as Prisma.InputJsonValue,
    },
    update: {
      apiToken: updated.secretKey,
      shopId: updated.userCode,
      clientId: updated.appId,
      isActive: true,
      isSandbox: !!updated.useTestHost,
      settings: {
        appSecret: updated.appSecret,
        payer: updated.payer,
        sender: updated.sender ? { ...updated.sender } : null,
        useTestHost: !!updated.useTestHost,
      } as Prisma.InputJsonValue,
    },
  });
  return updated;
}

const WAREHOUSE_SENDER_SELECT = {
  id: true,
  name: true,
  code: true,
  phone: true,
  province: true,
  district: true,
  ward: true,
  detailAddress: true,
  isDefault: true,
  isActive: true,
} as const;

/**
 * Nguoi gui/lay hang luon lay dia chi tu kho xuat hang cua don.
 * Khong co warehouseId (nhan mau, kiem tra cau hinh) thi dung kho mac
 * dinh, sau do kho dang hoat dong dau tien. Ten/SDT nguoi gui lay tu
 * cau hinh SPX neu co; SDT kho thang SDT cau hinh cu.
 */
export async function resolveWarehouseSender(
  warehouseId?: string | null
): Promise<WarehouseSender> {
  const prisma = getPrisma();
  const [config, warehouse] = await Promise.all([
    getSpxConfig(),
    warehouseId
      ? prisma.warehouse.findUnique({
          where: { id: warehouseId },
          select: WAREHOUSE_SENDER_SELECT,
        })
      : prisma.warehouse.findFirst({
          where: { isDefault: true },
          select: WAREHOUSE_SENDER_SELECT,
        }),
  ]);
  const fallbackWarehouse =
    warehouse ||
    (warehouseId
      ? null
      : await prisma.warehouse.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: "asc" },
          select: WAREHOUSE_SENDER_SELECT,
        }));
  return senderFromWarehouse(fallbackWarehouse, config?.sender);
}

export function maskCode(code: string): string {
  const c = (code || "").trim();
  if (c.length <= 4) return "•".repeat(Math.max(c.length, 1));
  return `${c.slice(0, 2)}${"•".repeat(c.length - 4)}${c.slice(-2)}`;
}

export function maskUserCode(userCode: string): string {
  return maskCode(userCode);
}

// Ban cong khai: du de giao dien hien thi trang thai, KHONG chua secretKey/appSecret.
// configured = du ca 4 key thi client moi goi duoc API.
export async function publicSpxConfig() {
  const [config, sender] = await Promise.all([
    getSpxConfig(),
    resolveWarehouseSender(),
  ]);
  const senderMissing = missingWarehouseSenderFields(sender);
  const senderPublic = {
    ...sender,
    source: "warehouse" as const,
    missingFields: senderMissing,
  };
  if (!config) {
    return {
      configured: false,
      maskedUserCode: "",
      maskedAppId: "",
      hasSenderAddress: senderMissing.length === 0,
      sender: senderPublic,
      senderSource: "warehouse" as const,
      senderMissing,
      payer: "CUSTOMER" as const,
      useTestHost: false,
      updatedAt: "",
    };
  }
  return {
    configured: !!(config.userCode && config.secretKey && config.appId && config.appSecret),
    maskedUserCode: maskCode(config.userCode),
    maskedAppId: maskCode(config.appId),
    hasSenderAddress: senderMissing.length === 0,
    // Dia chi lay hang lay tu kho mac dinh; cau hinh SPX chi giu ten/SDT
    // nguoi gui va nguoi tra cuoc. Chi tra qua route da dang nhap.
    sender: senderPublic,
    senderSource: "warehouse" as const,
    senderMissing,
    payer: config.payer,
    useTestHost: !!config.useTestHost,
    updatedAt: config.updatedAt || "",
  };
}
