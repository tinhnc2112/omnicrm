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

function toSpxConfig(row: any): SpxCarrierConfig | null {
  if (!row) return null;
  const settings = (row.settings || {}) as any;
  // Duong cookie tam thoi chi can dia chi lay hang (sender), khong can key
  // chinh thuc — nen hang chi co sender (chua co key) van doc duoc.
  if (!row.shopId && !row.apiToken && !settings.sender) return null;
  return {
    userCode: row.shopId || "",
    secretKey: row.apiToken || "",
    appId: row.clientId || "",
    appSecret: settings.appSecret || "",
    payer: settings.payer === "SHOP" ? "SHOP" : "CUSTOMER",
    sender: settings.sender || undefined,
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
    sender: patch.sender ?? current?.sender,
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

// Ban cong khai: du de giao dien hien thi trang thai, KHONG chua secretKey/appSecret.
// configured = du ca 4 key thi client moi goi duoc API.
export async function publicSpxConfig() {
  const config = await getSpxConfig();
  if (!config) {
    return {
      configured: false,
      maskedUserCode: "",
      maskedAppId: "",
      hasSenderAddress: false,
      payer: "CUSTOMER" as const,
      useTestHost: false,
      updatedAt: "",
    };
  }
  const senderOk = !!(
    config.sender &&
    config.sender.name &&
    config.sender.phone &&
    config.sender.state &&
    config.sender.city &&
    config.sender.detailAddress
  );
  return {
    configured: !!(config.userCode && config.secretKey && config.appId && config.appSecret),
    maskedUserCode: maskCode(config.userCode),
    maskedAppId: maskCode(config.appId),
    hasSenderAddress: senderOk,
    // Dia chi lay hang cua shop (khong phai secret) — modal cau hinh dung
    // de hien lai cho anh sua; chi tra qua route da dang nhap.
    sender: config.sender || null,
    payer: config.payer,
    useTestHost: !!config.useTestHost,
    updatedAt: config.updatedAt || "",
  };
}
