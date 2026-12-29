// Server-side Facebook Ads configuration (user token + ad accounts).
// The user token is write-only: it is stored in AppConfig, used only by
// server code, and never returned by any API or logged. Public status
// goes through publicAdsStatus() in facebookAdsLogic.js.
import { getPrisma } from "./prisma";
import {
  collectPaginated,
  isUsableAdAccount,
  mergeAdsConfigRows,
  normalizeAdAccountId,
  parseAdAccountIds,
  publicAdsStatus,
  sanitizeMetaError,
} from "./facebookAdsLogic.js";

export const ADS_CONFIG_KEYS = [
  "fb_ads_user_token",
  "fb_ads_account_id",
  "fb_ads_account_ids",
  "fb_ads_accounts_meta",
  "fb_ads_token_meta",
  "fb_ads_last_sync_status",
];

export interface AdsAccountMeta {
  id: string;
  name: string;
  accountStatus: number | null;
  currency?: string;
  timezoneName?: string;
}

export interface AdsConfig {
  userToken: string;
  accountIds: string[];
  accounts: AdsAccountMeta[];
  tokenMeta: {
    hasAdsRead: boolean | null;
    scopes: string[];
    expiresAt: string | null;
    dataAccessExpiresAt: string | null;
    updatedAt: string | null;
    lastCheckedAt: string | null;
    lastError: string;
    source: string | null;
  };
  lastSync: any;
}

export async function getAdsConfig(): Promise<AdsConfig> {
  const prisma = getPrisma();
  const rows = await prisma.appConfig.findMany({
    where: { key: { in: ADS_CONFIG_KEYS } },
    select: { key: true, value: true },
  });
  return mergeAdsConfigRows(rows) as AdsConfig;
}

export async function getPublicAdsStatus() {
  return publicAdsStatus(await getAdsConfig());
}

async function writeConfig(entries: Array<[string, string]>): Promise<void> {
  if (entries.length === 0) return;
  const prisma = getPrisma();
  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.appConfig.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      })
    )
  );
}

export async function saveAdsLastSyncStatus(status: any): Promise<void> {
  const safe = { ...status };
  delete safe.userToken;
  delete safe.token;
  if (safe.error) safe.error = sanitizeMetaError(safe.error);
  if (Array.isArray(safe.errors)) {
    safe.errors = safe.errors.map((e: any) =>
      typeof e === "string" ? sanitizeMetaError(e) : { ...e, error: sanitizeMetaError(e?.error || "") }
    );
  }
  await writeConfig([
    ["fb_ads_last_sync_status", JSON.stringify({ ...safe, at: new Date().toISOString() })],
  ]).catch(() => {});
}

interface GraphResult {
  data: any;
  paging?: any;
}

async function graphGet(
  path: string,
  token: string,
  params: Record<string, string> = {},
  fetchImpl: typeof fetch = fetch
): Promise<GraphResult> {
  const url = new URL(`https://graph.facebook.com/v21.0/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetchImpl(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    const err: any = new Error(
      sanitizeMetaError(data?.error?.message || `Meta Graph lỗi ${res.status}`, [token])
    );
    err.metaCode = data?.error?.code;
    err.metaSubcode = data?.error?.error_subcode;
    throw err;
  }
  return data;
}

/** Paginated /me/adaccounts discovery. Returns usable accounts only. */
export async function discoverAdAccounts(
  userToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<AdsAccountMeta[]> {
  const collected = await collectPaginated(
    (after: string | undefined) =>
      graphGet(
        "me/adaccounts",
        userToken,
        {
          fields: "id,account_id,name,account_status,currency,timezone_name",
          limit: "100",
          ...(after ? { after } : {}),
        },
        fetchImpl
      ),
    { maxItems: 2000, maxPages: 20 }
  );
  const accounts: AdsAccountMeta[] = [];
  for (const row of collected.items) {
    const id = normalizeAdAccountId(row.account_id || row.id);
    if (!id) continue;
    accounts.push({
      id,
      name: String(row.name || ""),
      accountStatus:
        row.account_status === undefined ? null : Number(row.account_status),
      currency: row.currency ? String(row.currency) : undefined,
      timezoneName: row.timezone_name ? String(row.timezone_name) : undefined,
    });
  }
  const deduped = [...new Map(accounts.map((a) => [a.id, a])).values()];
  return deduped.filter(isUsableAdAccount);
}

export interface TokenInspection {
  hasAdsRead: boolean;
  scopes: string[];
  expiresAt: string | null;
  dataAccessExpiresAt: string | null;
  isValid: boolean;
}

/**
 * Inspect a user token. With app id+secret we can read expiry from
 * /debug_token; without them /me/permissions still proves ads_read.
 */
export async function inspectUserToken(
  userToken: string,
  opts: { appId?: string; appSecret?: string; fetchImpl?: typeof fetch } = {}
): Promise<TokenInspection> {
  const fetchImpl = opts.fetchImpl || fetch;
  let scopes: string[] = [];
  let hasAdsRead = false;
  const perms: any = await graphGet("me/permissions", userToken, {}, fetchImpl);
  for (const row of perms.data || []) {
    if (row.status === "granted") scopes.push(String(row.permission));
  }
  hasAdsRead = scopes.includes("ads_read");

  let expiresAt: string | null = null;
  let dataAccessExpiresAt: string | null = null;
  let isValid = true;
  if (opts.appId && opts.appSecret) {
    try {
      // input_token goes in the POST body, never the URL.
      const res = await fetchImpl("https://graph.facebook.com/v21.0/debug_token", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${opts.appId}|${opts.appSecret}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ input_token: userToken }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      const info = data?.data;
      if (info) {
        isValid = info.is_valid !== false;
        if (Array.isArray(info.scopes) && info.scopes.length) {
          scopes = info.scopes.map(String);
          hasAdsRead = scopes.includes("ads_read");
        }
        if (info.expires_at) {
          expiresAt = new Date(Number(info.expires_at) * 1000).toISOString();
        }
        if (info.data_access_expires_at) {
          dataAccessExpiresAt = new Date(
            Number(info.data_access_expires_at) * 1000
          ).toISOString();
        }
      }
    } catch {
      // Expiry is best-effort; permissions already proved ads_read.
    }
  }
  return { hasAdsRead, scopes, expiresAt, dataAccessExpiresAt, isValid };
}

export interface SaveAdsTokenResult {
  saved: boolean;
  hasAdsRead: boolean;
  accounts: AdsAccountMeta[];
  warning: string;
  status: ReturnType<typeof publicAdsStatus>;
}

/**
 * Validate + store a user token for ads. Rules:
 * - Token without ads_read never overwrites a stored token.
 * - Discovery failure keeps previously stored accounts and warns.
 * - Explicit account IDs (manual entry) are unioned with discovery;
 *   discovered metadata is merged in for names/status.
 */
export async function saveAdsUserToken(input: {
  userToken: string;
  accountIds?: string[] | string;
  appId?: string;
  appSecret?: string;
  source: "exchange-token" | "settings" | "oauth";
  fetchImpl?: typeof fetch;
}): Promise<SaveAdsTokenResult> {
  const userToken = String(input.userToken || "").trim();
  const existing = await getAdsConfig();
  if (!userToken) {
    return {
      saved: false,
      hasAdsRead: false,
      accounts: existing.accounts,
      warning: "Chưa nhập User Token.",
      status: publicAdsStatus(existing),
    };
  }

  let inspection: TokenInspection;
  try {
    inspection = await inspectUserToken(userToken, {
      appId: input.appId,
      appSecret: input.appSecret,
      fetchImpl: input.fetchImpl,
    });
  } catch (err: any) {
    const warning = `Không kiểm tra được User Token: ${sanitizeMetaError(err, [userToken])}`;
    await writeConfig([
      [
        "fb_ads_token_meta",
        JSON.stringify({
          ...existing.tokenMeta,
          lastCheckedAt: new Date().toISOString(),
          lastError: warning,
        }),
      ],
    ]).catch(() => {});
    return {
      saved: false,
      hasAdsRead: false,
      accounts: existing.accounts,
      warning,
      status: publicAdsStatus(await getAdsConfig()),
    };
  }

  if (!inspection.isValid || !inspection.hasAdsRead) {
    const warning = !inspection.isValid
      ? "User Token không còn hiệu lực; chưa lưu, giữ nguyên cấu hình cũ."
      : "User Token không có quyền ads_read (hãy tick ads_read khi tạo token); chưa lưu, giữ nguyên cấu hình cũ.";
    await writeConfig([
      [
        "fb_ads_token_meta",
        JSON.stringify({
          ...existing.tokenMeta,
          // Only record the missing-scope fact when there is no good
          // stored token to protect.
          hasAdsRead: existing.userToken ? existing.tokenMeta.hasAdsRead : false,
          lastCheckedAt: new Date().toISOString(),
          lastError: warning,
        }),
      ],
    ]).catch(() => {});
    return {
      saved: false,
      hasAdsRead: false,
      accounts: existing.accounts,
      warning,
      status: publicAdsStatus(await getAdsConfig()),
    };
  }

  let discovered: AdsAccountMeta[] = [];
  let warning = "";
  try {
    discovered = await discoverAdAccounts(userToken, input.fetchImpl);
  } catch (err: any) {
    warning = `Đã lưu User Token nhưng không tự lấy được danh sách tài khoản quảng cáo: ${sanitizeMetaError(err, [userToken])}`;
  }

  const explicitIds = parseAdAccountIds(input.accountIds || []);
  // Union: manually entered IDs plus every usable discovered account,
  // so saving a fresh token never drops accounts Meta reports.
  const accountIds = parseAdAccountIds([
    ...explicitIds,
    ...discovered.map((a) => a.id),
    ...(explicitIds.length === 0 && discovered.length === 0
      ? existing.accountIds
      : []),
  ]);
  if (accountIds.length === 0 && !warning) {
    warning =
      "Đã lưu User Token (có ads_read) nhưng chưa tìm thấy tài khoản quảng cáo nào; nhập Ad Account ID trong Cài đặt.";
  }
  const accounts: AdsAccountMeta[] = accountIds.map((id) => {
    const found =
      discovered.find((a) => a.id === id) ||
      existing.accounts.find((a) => a.id === id);
    return found || { id, name: "", accountStatus: null };
  });

  const now = new Date().toISOString();
  await writeConfig([
    ["fb_ads_user_token", userToken],
    ["fb_ads_account_ids", JSON.stringify(accountIds)],
    // Legacy single-account key kept in sync for older readers.
    ["fb_ads_account_id", accountIds[0] || ""],
    ["fb_ads_accounts_meta", JSON.stringify(accounts)],
    [
      "fb_ads_token_meta",
      JSON.stringify({
        hasAdsRead: true,
        scopes: inspection.scopes,
        expiresAt: inspection.expiresAt,
        dataAccessExpiresAt: inspection.dataAccessExpiresAt,
        updatedAt: now,
        lastCheckedAt: now,
        lastError: warning,
        source: input.source,
      }),
    ],
  ]);

  return {
    saved: true,
    hasAdsRead: true,
    accounts,
    warning,
    status: publicAdsStatus(await getAdsConfig()),
  };
}

/** Save account IDs without touching the stored token (settings form). */
export async function saveAdsAccountIds(
  accountIdsInput: string[] | string
): Promise<ReturnType<typeof publicAdsStatus>> {
  const existing = await getAdsConfig();
  const accountIds = parseAdAccountIds(accountIdsInput);
  const accounts: AdsAccountMeta[] = accountIds.map(
    (id) =>
      existing.accounts.find((a) => a.id === id) || {
        id,
        name: "",
        accountStatus: null,
      }
  );
  await writeConfig([
    ["fb_ads_account_ids", JSON.stringify(accountIds)],
    ["fb_ads_account_id", accountIds[0] || ""],
    ["fb_ads_accounts_meta", JSON.stringify(accounts)],
  ]);
  return publicAdsStatus(await getAdsConfig());
}

/** Re-check the stored token + accounts without exposing the token. */
export async function checkAdsConnection(opts: {
  appId?: string;
  appSecret?: string;
} = {}): Promise<{ ok: boolean; warning: string; status: ReturnType<typeof publicAdsStatus> }> {
  const existing = await getAdsConfig();
  if (!existing.userToken) {
    return {
      ok: true,
      warning: "Bình luận quảng cáo lấy bằng Page token/webhook feed; ads_read chỉ là tùy chọn bổ sung.",
      status: publicAdsStatus(existing),
    };
  }
  const result = await saveAdsUserToken({
    userToken: existing.userToken,
    accountIds: existing.accountIds,
    appId: opts.appId,
    appSecret: opts.appSecret,
    source: (existing.tokenMeta.source as any) || "settings",
  });
  return { ok: result.saved, warning: result.warning, status: result.status };
}
