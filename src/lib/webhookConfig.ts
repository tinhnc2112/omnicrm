// Cau hinh Facebook webhook — GĐ2 Neon (Prisma).
// Trang ket noi (= Channel type FACEBOOK_PAGE) + cau hinh app (= AppConfig).
// Secret (Verify Token, PULL_SECRET, App Secret) doc tu AppConfig truoc,
// roi moi fallback sang env — KHONG tra secret ra frontend (chi co
// hasVerifyToken o route config). facebookCookie/facebookAdminUid KHONG
// dua len DB (theo thiet ke GD2); duong resolve bang cookie se fallback
// ve tim kiem.
import { getPrisma } from "./prisma";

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

async function getAppConfigMap(): Promise<Record<string, string>> {
  const prisma = getPrisma();
  const rows = await prisma.appConfig.findMany();
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

async function setAppConfig(key: string, value: string): Promise<void> {
  const prisma = getPrisma();
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

function toConnectedPage(row: any): ConnectedPageConfig {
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
  const prisma = getPrisma();
  const [cfg, pages] = await Promise.all([
    getAppConfigMap(),
    prisma.channel.findMany({
      where: { type: "FACEBOOK_PAGE" },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const connectedPages = pages.map(toConnectedPage);
  const defaultPageId = cfg.default_page_id || connectedPages[0]?.pageId || "";
  const def = connectedPages.find((p) => p.pageId === defaultPageId) || connectedPages[0];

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
    publicDomain: cfg.public_domain || process.env.PUBLIC_DOMAIN || "",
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
  if (config.verifyToken !== undefined) {
    await setAppConfig("verify_token", config.verifyToken);
  }
  if (config.publicDomain !== undefined) {
    await setAppConfig("public_domain", config.publicDomain);
  }
  if (config.fbWorkerUrl !== undefined) {
    await setAppConfig("fb_worker_url", config.fbWorkerUrl);
  }
  if (config.fbWorkerPullSecret !== undefined) {
    await setAppConfig("fb_worker_pull_secret", config.fbWorkerPullSecret);
  }
  if (config.fbWorkerLastPulledAt !== undefined) {
    await setAppConfig(
      "fb_worker_last_pulled_at",
      String(config.fbWorkerLastPulledAt)
    );
  }
  if ((config as any).appSecret !== undefined) {
    await setAppConfig("app_secret", String((config as any).appSecret));
  }
  if (Array.isArray(config.connectedPages)) {
    for (const p of config.connectedPages) {
      await upsertPageChannel(p);
    }
  }
  if (config.pageId) {
    const page: ConnectedPageConfig = {
      pageId: config.pageId,
      pageName: config.pageName || "Fanpage Facebook",
      pageAccessToken: config.pageAccessToken || "",
      pageAvatar: config.pageAvatar || "",
      connectedAt: config.connectedAt || new Date().toISOString(),
      isActive: true,
    };
    await upsertPageChannel(page);
    const cfg = await getAppConfigMap();
    if (!cfg.default_page_id) {
      await setAppConfig("default_page_id", config.pageId);
    }
  }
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
      name: page.pageName,
      externalId: page.pageId,
      avatar: page.pageAvatar || "",
      accessToken: page.pageAccessToken || "",
      isConnected: page.isActive !== false,
      isCombined: true,
      defaultWarehouseId: page.defaultWarehouseId || null,
    },
    update: {
      name: page.pageName,
      avatar: page.pageAvatar || "",
      // Token chi ghi de khi co gia tri moi (o nhap de trong = giu token cu).
      ...(page.pageAccessToken ? { accessToken: page.pageAccessToken } : {}),
      isConnected: page.isActive !== false,
      defaultWarehouseId:
        page.defaultWarehouseId !== undefined ? page.defaultWarehouseId : undefined,
    },
  });
}

export async function getAllConnectedPages(): Promise<ConnectedPageConfig[]> {
  const prisma = getPrisma();
  const rows = await prisma.channel.findMany({
    where: { type: "FACEBOOK_PAGE" },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toConnectedPage);
}

// Ban cong khai cua danh sach trang: chi du de giao dien hien thi,
// KHONG bao gio dua Page Access Token ra ngoai qua API.
export async function publicConnectedPages() {
  const pages = await getAllConnectedPages();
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
  const cfg = await getAppConfigMap();
  const pages = await getAllConnectedPages();
  if (pages.length === 1 || !cfg.default_page_id) {
    await setAppConfig("default_page_id", page.pageId);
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
  const cfg = await getAppConfigMap();
  if (cfg.default_page_id === pageId) {
    const pages = await getAllConnectedPages();
    const next = pages.find((p) => p.isActive);
    await setAppConfig("default_page_id", next?.pageId || "");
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
  return getAllConnectedPages();
}
