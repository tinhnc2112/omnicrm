// Cau hinh Facebook webhook — GĐ2 Neon (Prisma).
// Trang ket noi (= Channel type FACEBOOK_PAGE) + cau hinh app (= AppConfig).
// Secret (Verify Token, PULL_SECRET, App Secret) doc tu AppConfig truoc,
// roi moi fallback sang env — KHONG tra secret ra frontend (chi co
// hasVerifyToken o route config). facebookCookie/facebookAdminUid KHONG
// dua len DB (theo thiet ke GD2); duong resolve bang cookie se fallback
// ve tim kiem.
import { getPrisma } from "./prisma";
import { isStaleBackendWebhookUrl } from "./facebookWebhookUrl";
import { activePagesOnly, pickDefaultActivePage } from "./connectedPageSelection";

export interface ConnectedPageConfig {
  pageId: string;
  pageName: string;
  pageAccessToken: string;
  pageAvatar?: string;
  connectedAt?: string;
  isActive: boolean;
  defaultWarehouseId?: string;
}

export interface FbWebhookConfig {
  verifyToken: string;
  publicDomain: string;
  pageAccessToken?: string;
  pageId?: string;
  pageName?: string;
  pageAvatar?: string;
  connectedAt?: string;
  connectedPages?: ConnectedPageConfig[];
  // Worker webhook rieng (Cloudflare): app keo tin Meta day ve tu Worker
  // thay vi poll Graph API. Pull secret chi luu trong cau hinh nay.
  fbWorkerUrl?: string;
  fbWorkerPullSecret?: string;
  fbWorkerLastPulledAt?: number;
  // App Secret (chi dung server-side de kiem HMAC webhook, khong tra ra ngoai).
  appSecret?: string;
}

const WORKER_URL_DEFAULT =
  "https://giavikinhmon-fb-webhook.tinhnc1.workers.dev";

const CONFIG_KEYS = [
  "verify_token", "public_domain", "default_page_id", "fb_worker_url",
  "fb_worker_pull_secret", "fb_worker_last_pulled_at", "app_secret",
];

async function getAppConfigMap(
  keys: string[] = CONFIG_KEYS
): Promise<Record<string, string>> {
  const prisma = getPrisma();
  const rows = await prisma.appConfig.findMany({
    where: { key: { in: keys } },
    select: { key: true, value: true },
  });
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

/** Read several AppConfig keys in one query (poll gate timestamps etc.). */
export async function getAppConfigValues(
  keys: string[]
): Promise<Record<string, string>> {
  return getAppConfigMap(keys);
}

// Short in-process cache: poll (5s) and send both need config+channels
// on every request; without this each paid 2 Neon queries. 5s TTL with
// explicit invalidation on every write through this module; other
// instances converge within the TTL.
const CONFIG_CACHE_TTL_MS = 5000;
let configCache: { value: FbWebhookConfig; expiresAt: number } | null = null;
let configInFlight: Promise<FbWebhookConfig> | null = null;

export function invalidateFbConfigCache(): void {
  configCache = null;
}

async function setAppConfig(key: string, value: string): Promise<void> {
  const prisma = getPrisma();
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

interface ChannelRow {
  externalId: string;
  name: string;
  accessToken: string | null;
  avatar: string | null;
  createdAt: Date | string | null;
  isConnected: boolean;
  defaultWarehouseId: string | null;
}

function toConnectedPage(row: ChannelRow): ConnectedPageConfig {
  return {
    pageId: row.externalId,
    pageName: row.name,
    pageAccessToken: row.accessToken || "",
    pageAvatar: row.avatar || "",
    connectedAt: row.createdAt
      ? (row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt))
      : undefined,
    isActive: !!row.isConnected,
    defaultWarehouseId: row.defaultWarehouseId || undefined,
  };
}

export async function getFbWebhookConfig(): Promise<FbWebhookConfig> {
  if (configCache && configCache.expiresAt > Date.now()) return configCache.value;
  if (configInFlight) return configInFlight;
  configInFlight = loadFbWebhookConfig()
    .then((value) => {
      configCache = { value, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS };
      return value;
    })
    .finally(() => {
      configInFlight = null;
    });
  return configInFlight;
}

async function loadFbWebhookConfig(): Promise<FbWebhookConfig> {
  const prisma = getPrisma();
  const [cfg, pages] = await Promise.all([
    getAppConfigMap(),
    // Chi Trang dang ket noi moi vao config: moi duong dung config
    // (webhook, gui tin, bai viet, token) deu khong cham duoc Trang da go.
    prisma.channel.findMany({
      where: { type: "FACEBOOK_PAGE", isConnected: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const connectedPages: ConnectedPageConfig[] = activePagesOnly(pages.map(toConnectedPage));
  const def = pickDefaultActivePage(connectedPages, cfg.default_page_id);

  return {
    // Bao mat (audit 03/12): KHONG dung token mac dinh. Truoc day neu
    // thieu cau hinh + thieu env thi dung "omnicrm_fb_webhook_2026" — gia
    // tri nay nam trong source nen khong phai bi mat; ke xau biet duoc thi
    // gia mao duoc webhook Meta. Gio fail closed: khong co token that thi
    // tra "" (route config se bao hasVerifyToken=false, webhook Meta se
    // tu choi xac minh). Token that dang nam trong .env.local
    // (FB_WEBHOOK_VERIFY_TOKEN) nen webhook van chay binh thuong.
    verifyToken:
      cfg.verify_token ||
      process.env.FB_WEBHOOK_VERIFY_TOKEN ||
      "",
    publicDomain: isStaleBackendWebhookUrl(cfg.public_domain || "") ? "" : cfg.public_domain || process.env.PUBLIC_DOMAIN || "",
    pageAccessToken: def?.pageAccessToken || undefined,
    pageId: def?.pageId || undefined,
    pageName: def?.pageName || undefined,
    pageAvatar: def?.pageAvatar || undefined,
    connectedAt: def?.connectedAt || undefined,
    connectedPages,
    fbWorkerUrl: cfg.fb_worker_url || WORKER_URL_DEFAULT,
    fbWorkerPullSecret: cfg.fb_worker_pull_secret || process.env.FB_WORKER_PULL_SECRET || "",
    fbWorkerLastPulledAt: cfg.fb_worker_last_pulled_at
      ? Number(cfg.fb_worker_last_pulled_at) || 0
      : 0,
    appSecret: cfg.app_secret || process.env.FACEBOOK_APP_SECRET || undefined,
  };
}

export async function saveFbWebhookConfig(
  config: Partial<FbWebhookConfig>
): Promise<FbWebhookConfig> {
  const prisma = getPrisma();
  // Khong ghi de gia tri da luu bang undefined: o nhap de trong nghia la giu nguyen.
  const writes: Array<[string, string]> = [];
  if (config.verifyToken !== undefined) writes.push(["verify_token", config.verifyToken]);
  if (config.publicDomain !== undefined) writes.push(["public_domain", config.publicDomain]);
  if (config.fbWorkerUrl !== undefined) writes.push(["fb_worker_url", config.fbWorkerUrl]);
  if (config.fbWorkerPullSecret !== undefined) writes.push(["fb_worker_pull_secret", config.fbWorkerPullSecret]);
  if (config.fbWorkerLastPulledAt !== undefined) {
    writes.push(["fb_worker_last_pulled_at", String(config.fbWorkerLastPulledAt)]);
  }
  if (config.appSecret !== undefined) writes.push(["app_secret", String(config.appSecret)]);
  if (writes.length > 0) {
    await prisma.$transaction(
      writes.map(([key, value]) =>
        prisma.appConfig.upsert({ where: { key }, create: { key, value }, update: { value } })
      )
    );
  }
  invalidateFbConfigCache();
  if (Array.isArray(config.connectedPages)) {
    for (const p of config.connectedPages) {
      await upsertPageChannel(p);
    }
  }
  if (config.pageId && config.pageAccessToken) {
    // Chi khi co token moi thi day moi la ket noi Trang chu dich. Luu
    // webhook kem pageId cu (trang Cai dat gui lai legacyPageId, khong
    // token) khong duoc bat lai hay ghi de ten/avatar cua Trang da go.
    const page: ConnectedPageConfig = {
      pageId: config.pageId,
      pageName: config.pageName || "",
      pageAccessToken: config.pageAccessToken,
      pageAvatar: config.pageAvatar || "",
      connectedAt: config.connectedAt || new Date().toISOString(),
      isActive: true,
    };
    await upsertPageChannel(page);
    const cfg = await getAppConfigMap(["default_page_id"]);
    if (!cfg.default_page_id) {
      await setAppConfig("default_page_id", config.pageId);
    }
  }
  invalidateFbConfigCache();
  return getFbWebhookConfig();
}

async function upsertPageChannel(page: ConnectedPageConfig): Promise<void> {
  const prisma = getPrisma();
  const channelId = `fb_${page.pageId}`;
  await prisma.channel.upsert({
    where: { id: channelId },
    create: {
      id: channelId,
      type: "FACEBOOK_PAGE",
      name: page.pageName || "Fanpage Facebook",
      externalId: page.pageId,
      avatar: page.pageAvatar || "",
      accessToken: page.pageAccessToken || "",
      isConnected: page.isActive !== false,
      isCombined: true,
      defaultWarehouseId: page.defaultWarehouseId || null,
    },
    update: {
      // Ten/avatar rong = giu nguyen ban da luu, khong ghi de thanh trong.
      ...(page.pageName ? { name: page.pageName } : {}),
      ...(page.pageAvatar ? { avatar: page.pageAvatar } : {}),
      // Token chi ghi de khi co gia tri moi (o nhap de trong = giu token cu).
      ...(page.pageAccessToken ? { accessToken: page.pageAccessToken } : {}),
      isConnected: page.isActive !== false,
      defaultWarehouseId:
        page.defaultWarehouseId !== undefined ? page.defaultWarehouseId : undefined,
    },
  });
}

export async function getAllConnectedPages(): Promise<ConnectedPageConfig[]> {
  // Reuse the cached config load (same channel query) instead of paying
  // a second Neon round-trip per caller.
  const config = await getFbWebhookConfig();
  return config.connectedPages || [];
}

// Ban cong khai cua danh sach trang: chi du de giao dien hien thi,
// KHONG bao gio dua Page Access Token ra ngoai qua API.
export async function publicConnectedPages(pages?: ConnectedPageConfig[]) {
  pages = pages || (await getAllConnectedPages());
  return pages.map((p) => ({
    pageId: p.pageId,
    pageName: p.pageName,
    pageAvatar: p.pageAvatar || "",
    connectedAt: p.connectedAt || "",
    isActive: p.isActive,
  }));
}

export async function addOrUpdateConnectedPage(
  page: ConnectedPageConfig
): Promise<ConnectedPageConfig[]> {
  await upsertPageChannel(page);
  invalidateFbConfigCache();
  const cfg = await getAppConfigMap(["default_page_id"]);
  const pages = await getAllConnectedPages();
  const isActivePage = pages.some((p) => p.pageId === page.pageId);
  if (isActivePage && (pages.length === 1 || !cfg.default_page_id)) {
    await setAppConfig("default_page_id", page.pageId);
    invalidateFbConfigCache();
  }
  return pages;
}

export async function removeConnectedPage(
  pageId: string
): Promise<ConnectedPageConfig[]> {
  const prisma = getPrisma();
  // Mem xoa (khong xoa dong Channel) de khoi xoa theo hoi thoai/tin
  // cua trang (Cascade). Trang bi go se hien la mat ket noi.
  await prisma.channel.updateMany({
    where: { type: "FACEBOOK_PAGE", externalId: pageId },
    data: { isConnected: false },
  });
  invalidateFbConfigCache();
  const cfg = await getAppConfigMap(["default_page_id"]);
  if (cfg.default_page_id === pageId) {
    const pages = await getAllConnectedPages();
    const next = pages[0];
    await setAppConfig("default_page_id", next?.pageId || "");
    invalidateFbConfigCache();
  }
  return getAllConnectedPages();
}

export async function toggleConnectedPage(
  pageId: string,
  isActive: boolean
): Promise<ConnectedPageConfig[]> {
  const prisma = getPrisma();
  await prisma.channel.updateMany({
    where: { type: "FACEBOOK_PAGE", externalId: pageId },
    data: { isConnected: isActive },
  });
  invalidateFbConfigCache();
  return getAllConnectedPages();
}
