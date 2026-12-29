import crypto from "node:crypto";
import { getPrisma } from "./prisma";
import { getFbWebhookConfig } from "./webhookConfig";
import { sanitizeMetaError } from "./facebookAdsLogic.js";

export const FACEBOOK_APP_ID = "1166854845794207";
export const FACEBOOK_OAUTH_SCOPES = [
  "pages_show_list",
  "pages_manage_metadata",
  "pages_messaging",
  "pages_read_engagement",
  // Đọc nội dung người dùng tạo trên Trang, gồm tác giả bình luận
  // (from{id,name,picture}) để Hộp thư hiện đúng tên/avatar khách.
  // Chưa duyệt Advanced Access: chỉ dùng được với tài khoản có vai
  // trò trong app/Trang của anh; người ngoài cần App Review.
  "pages_read_user_content",
  "business_management",
  // ads_read is "ready for testing" (not yet App-Review approved): it
  // works for the app owner's own ad accounts so OmniCRM can find ad
  // posts/dark posts and read their comments with the Page token.
  // Other people's ad accounts need the approved permission first.
  "ads_read",
] as const;
export const FACEBOOK_OAUTH_CALLBACK_PATH = "/api/facebook/oauth/callback";
export const FACEBOOK_PRODUCTION_ORIGIN = "https://omnicrm-omini6.vercel.app";

const STATE_TTL_MS = 10 * 60 * 1000;
const PENDING_TTL_MS = 15 * 60 * 1000;
const GRAPH_VERSION = "v21.0";

export interface FacebookOAuthPage {
  pageId: string;
  pageName: string;
  pageAvatar: string;
  tasks: string[];
}

interface OAuthStateRecord {
  email: string;
  returnOrigin: string;
  redirectUri: string;
  expiresAt: number;
}

export interface FacebookOAuthPending {
  email: string;
  userToken: string;
  pages: FacebookOAuthPage[];
  expiresAt: number;
}

function appId(): string {
  return (process.env.FACEBOOK_APP_ID || FACEBOOK_APP_ID).trim();
}

export function facebookOAuthRedirectUri(): string {
  const configured = (process.env.FACEBOOK_OAUTH_REDIRECT_URI || "").trim();
  if (configured) {
    const url = new URL(configured);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !local) {
      throw new Error("FACEBOOK_OAUTH_REDIRECT_URI phải dùng HTTPS.");
    }
    if (url.pathname !== FACEBOOK_OAUTH_CALLBACK_PATH) {
      throw new Error(`FACEBOOK_OAUTH_REDIRECT_URI phải kết thúc bằng ${FACEBOOK_OAUTH_CALLBACK_PATH}.`);
    }
    return url.toString();
  }
  // Meta requires an HTTPS callback for a Live app. The Desktop/local app
  // therefore starts OAuth locally, Meta returns to production, and the
  // production callback sends the browser back to the local Settings page.
  // Both runtimes share Neon, so the short-lived pending record is available.
  return `${FACEBOOK_PRODUCTION_ORIGIN}${FACEBOOK_OAUTH_CALLBACK_PATH}`;
}

export function allowedFacebookOAuthReturnOrigin(origin: string | null): string {
  const allowed = new Set([
    FACEBOOK_PRODUCTION_ORIGIN,
    "http://127.0.0.1:3000",
    "http://localhost:3000",
  ]);
  if (origin && allowed.has(origin)) return origin;
  return FACEBOOK_PRODUCTION_ORIGIN;
}

export function buildFacebookOAuthUrl(state: string, redirectUri: string): string {
  const url = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", appId());
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", FACEBOOK_OAUTH_SCOPES.join(","));
  url.searchParams.set("response_type", "code");
  // Ask again when a previous grant was partial, without forcing a fresh
  // Facebook password login for an already signed-in account.
  url.searchParams.set("auth_type", "rerequest");
  return url.toString();
}

function encryptionKey(): Buffer {
  const secret = (process.env.AUTH_SESSION_SECRET || "").trim();
  if (!secret) throw new Error("AUTH_SESSION_SECRET chưa được cấu hình trên máy chủ.");
  return crypto.createHash("sha256").update(`omnicrm-facebook-oauth:${secret}`).digest();
}

export function encryptFacebookOAuthPayload(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptFacebookOAuthPayload<T>(value: string): T {
  const [version, ivText, tagText, encryptedText] = value.split(".");
  if (version !== "v1" || !ivText || !tagText || !encryptedText) {
    throw new Error("Phiên kết nối Facebook không hợp lệ.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivText, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plain) as T;
}

function stateKey(state: string): string {
  const hash = crypto.createHash("sha256").update(state).digest("hex");
  return `facebook_oauth_state:${hash}`;
}

function pendingKey(id: string): string {
  return `facebook_oauth_pending:${id}`;
}

async function putConfig(key: string, value: string): Promise<void> {
  const prisma = getPrisma();
  await prisma.appConfig.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

async function takeConfig(key: string): Promise<string | null> {
  const prisma = getPrisma();
  const row = await prisma.appConfig.findUnique({ where: { key } });
  if (!row) return null;
  await prisma.appConfig.delete({ where: { key } }).catch(() => undefined);
  return row.value;
}

export async function createFacebookOAuthState(input: {
  email: string;
  returnOrigin: string;
  redirectUri: string;
}): Promise<string> {
  const state = crypto.randomBytes(32).toString("base64url");
  const record: OAuthStateRecord = {
    email: input.email.toLowerCase(),
    returnOrigin: input.returnOrigin,
    redirectUri: input.redirectUri,
    expiresAt: Date.now() + STATE_TTL_MS,
  };
  await putConfig(stateKey(state), encryptFacebookOAuthPayload(record));
  return state;
}

export async function consumeFacebookOAuthState(state: string): Promise<OAuthStateRecord> {
  if (!state || state.length < 32) throw new Error("Phiên kết nối Facebook không hợp lệ.");
  const encrypted = await takeConfig(stateKey(state));
  if (!encrypted) throw new Error("Phiên kết nối Facebook đã hết hạn hoặc đã được dùng. Hãy bấm Kết nối Facebook lại.");
  const record = decryptFacebookOAuthPayload<OAuthStateRecord>(encrypted);
  if (!record.email || !record.returnOrigin || !record.redirectUri || record.expiresAt <= Date.now()) {
    throw new Error("Phiên kết nối Facebook đã hết hạn. Hãy bấm Kết nối Facebook lại.");
  }
  return record;
}

export async function saveFacebookOAuthPending(
  pending: Omit<FacebookOAuthPending, "expiresAt">
): Promise<string> {
  const id = crypto.randomBytes(24).toString("base64url");
  const record: FacebookOAuthPending = {
    ...pending,
    email: pending.email.toLowerCase(),
    expiresAt: Date.now() + PENDING_TTL_MS,
  };
  await putConfig(pendingKey(id), encryptFacebookOAuthPayload(record));
  return id;
}

export async function readFacebookOAuthPending(
  id: string,
  email: string,
  consume = false
): Promise<FacebookOAuthPending> {
  if (!/^[A-Za-z0-9_-]{24,}$/.test(id)) throw new Error("Phiên chọn Page không hợp lệ.");
  const prisma = getPrisma();
  const key = pendingKey(id);
  const row = consume
    ? null
    : await prisma.appConfig.findUnique({ where: { key } });
  const encrypted = consume ? await takeConfig(key) : row?.value || null;
  if (!encrypted) throw new Error("Phiên chọn Page đã hết hạn. Hãy bấm Kết nối Facebook lại.");
  const record = decryptFacebookOAuthPayload<FacebookOAuthPending>(encrypted);
  if (record.expiresAt <= Date.now()) {
    await prisma.appConfig.delete({ where: { key } }).catch(() => undefined);
    throw new Error("Phiên chọn Page đã hết hạn. Hãy bấm Kết nối Facebook lại.");
  }
  if (record.email !== email.toLowerCase()) {
    throw new Error("Phiên chọn Page không thuộc tài khoản OmniCRM đang đăng nhập.");
  }
  return record;
}

export async function deleteFacebookOAuthPending(id: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{24,}$/.test(id)) return;
  await getPrisma().appConfig.delete({ where: { key: pendingKey(id) } }).catch(() => undefined);
}

async function graphJson(
  path: string,
  init: RequestInit,
  secrets: string[]
): Promise<any> {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    ...init,
    signal: AbortSignal.timeout(15000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    throw new Error(
      sanitizeMetaError(data?.error?.message || "Meta không xử lý được yêu cầu kết nối Facebook.", secrets)
    );
  }
  return data;
}

async function appSecret(): Promise<string> {
  const config = await getFbWebhookConfig();
  const secret = (config.appSecret || process.env.FACEBOOK_APP_SECRET || "").trim();
  if (!secret) {
    throw new Error(
      "Chưa có App Secret trên máy chủ. Anh nhập App Secret trong Cài đặt Facebook hoặc biến FACEBOOK_APP_SECRET rồi thử lại; không gửi App Secret qua chat."
    );
  }
  return secret;
}

export async function exchangeFacebookOAuthCode(code: string, redirectUri: string): Promise<string> {
  const secret = await appSecret();
  const shortData = await graphJson(
    "oauth/access_token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: appId(),
        client_secret: secret,
        redirect_uri: redirectUri,
        code,
      }),
    },
    [code, secret]
  );
  const shortToken = String(shortData.access_token || "");
  if (!shortToken) throw new Error("Meta không trả token đăng nhập Facebook.");

  const longData = await graphJson(
    "oauth/access_token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: appId(),
        client_secret: secret,
        fb_exchange_token: shortToken,
      }),
    },
    [shortToken, secret]
  );
  const longToken = String(longData.access_token || "");
  if (!longToken) throw new Error("Meta không trả token dài hạn.");
  return longToken;
}

export interface FacebookOAuthAccountPage extends FacebookOAuthPage {
  accessToken: string;
}

export async function fetchFacebookOAuthPages(
  userToken: string,
  includeAccessToken = false
): Promise<FacebookOAuthAccountPage[]> {
  const pages: FacebookOAuthAccountPage[] = [];
  let nextUrl: string | null = null;
  do {
    const url: URL = nextUrl
      ? new URL(nextUrl)
      : new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/accounts`);
    if (!nextUrl) {
      url.searchParams.set(
        "fields",
        includeAccessToken ? "id,name,picture,tasks,access_token" : "id,name,picture,tasks"
      );
      url.searchParams.set("limit", "50");
    }
    const res: Response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${userToken}` },
      signal: AbortSignal.timeout(15000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      throw new Error(
        sanitizeMetaError(data?.error?.message || "Không lấy được danh sách Page từ Facebook.", [userToken])
      );
    }
    for (const row of Array.isArray(data.data) ? data.data : []) {
      if (!row?.id) continue;
      pages.push({
        pageId: String(row.id),
        pageName: String(row.name || "Fanpage Facebook"),
        pageAvatar: String(row.picture?.data?.url || ""),
        tasks: Array.isArray(row.tasks) ? row.tasks.map(String) : [],
        accessToken: includeAccessToken ? String(row.access_token || "") : "",
      });
    }
    nextUrl = typeof data?.paging?.next === "string" ? data.paging.next : null;
  } while (nextUrl && pages.length < 500);
  return pages;
}

export async function verifyFacebookPageToken(pageId: string, pageToken: string): Promise<void> {
  if (!pageToken) throw new Error("Meta không trả Page Access Token cho Page đã chọn.");
  const data = await graphJson(
    "me?fields=id,name",
    { headers: { Authorization: `Bearer ${pageToken}` } },
    [pageToken]
  );
  if (String(data.id || "") !== pageId) {
    throw new Error("Page Access Token Meta trả về không khớp Page đã chọn; chưa cập nhật kết nối.");
  }
}
