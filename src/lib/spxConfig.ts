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

function normalizeSender(sender: any): SpxSenderInfo | undefined {
  if (!sender) return undefined;
  // Địa chỉ kho/lấy hàng SPX là cấu hình riêng trong settings.sender.
  // Nó tách khỏi địa chỉ in trên nhãn (AppConfig) và địa chỉ kho GV01.
  return {
    name: String(sender.name || "").trim(),
    phone: String(sender.phone || "").trim(),
    state: String(sender.state || "").trim(),
    city: String(sender.city || "").trim(),
    district: String(sender.district || "").trim(),
    detailAddress: String(sender.detailAddress || "").trim(),
  };
}

function toSpxConfig(row: any): SpxCarrierConfig | null {
  if (!row) return null;
  const settings = (row.settings || {}) as any;
  // Duong cookie tam thoi chi can cau hinh nguoi gui/lay hang SPX,
  // khong can key chinh thuc — nen hang chi co sender van doc duoc.
  if (!row.shopId && !row.apiToken && !settings.sender) return null;
  return {
    userCode: row.shopId || "",
    secretKey: row.apiToken || "",
    appId: row.clientId || "",
    appSecret: settings.appSecret || "",
    payer: settings.payer === "SHOP" ? "SHOP" : "CUSTOMER",
    sender: normalizeSender(settings.sender),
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
    sender: normalizeSender(patch.sender ?? current?.sender),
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

export function maskCode(code: string): string {
  const c = (code || "").trim();
  if (c.length <= 4) return "•".repeat(Math.max(c.length, 1));
  return `${c.slice(0, 2)}${"•".repeat(c.length - 4)}${c.slice(-2)}`;
}

export function maskUserCode(userCode: string): string {
  return maskCode(userCode);
}

export function missingSpxSenderFields(sender?: SpxSenderInfo): string[] {
  const missing: string[] = [];
  if (!sender?.name) missing.push("tên người gửi");
  if (!sender?.phone) missing.push("SĐT người gửi");
  if (!sender?.detailAddress) missing.push("địa chỉ chi tiết kho/lấy hàng SPX");
  if (!sender?.city) missing.push("quận/huyện kho/lấy hàng SPX");
  if (!sender?.state) missing.push("tỉnh/thành phố kho/lấy hàng SPX");
  return missing;
}

// Ban cong khai: du de giao dien hien thi trang thai, KHONG chua secretKey/appSecret.
// configured = du ca 4 key thi client moi goi duoc API.
export async function publicSpxConfig() {
  const config = await getSpxConfig();
  const sender = config?.sender;
  const senderMissing = missingSpxSenderFields(sender);
  const senderPublic = sender
    ? { ...sender, source: "spx-config" as const, missingFields: senderMissing }
    : undefined;
  if (!config) {
    return {
      configured: false,
      maskedUserCode: "",
      maskedAppId: "",
      hasSenderAddress: false,
      sender: senderPublic,
      senderSource: "spx-config" as const,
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
    // Đây là địa chỉ kho/lấy hàng SPX, tách riêng địa chỉ in trên nhãn.
    sender: senderPublic,
    senderSource: "spx-config" as const,
    senderMissing,
    payer: config.payer,
    useTestHost: !!config.useTestHost,
    updatedAt: config.updatedAt || "",
  };
}
