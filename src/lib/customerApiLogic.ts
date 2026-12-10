// Pure validation/pagination rules for /api/customers.
// Aggregate fields (totalOrders/totalSpent/returnRate) are computed by
// the server from orders; a client must never write them directly.

export const CUSTOMER_LIST_DEFAULT_LIMIT = 200;
export const CUSTOMER_LIST_MAX_LIMIT = 500;
export const CUSTOMER_IDS_MAX = 200;

export interface Pagination {
  limit: number;
  offset: number;
}

export function parsePagination(params: URLSearchParams): Pagination {
  const rawLimit = Number(params.get("limit"));
  const rawOffset = Number(params.get("offset"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(CUSTOMER_LIST_MAX_LIMIT, Math.floor(rawLimit))
    : CUSTOMER_LIST_DEFAULT_LIMIT;
  const offset = Number.isFinite(rawOffset) && rawOffset > 0
    ? Math.min(1_000_000, Math.floor(rawOffset))
    : 0;
  return { limit, offset };
}

/** Parse ?ids=a,b,c into a bounded, de-duplicated id list. */
export function parseCustomerIds(params: URLSearchParams): string[] {
  const raw = params.get("ids") || "";
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && id.length <= 200);
  return [...new Set(ids)].slice(0, CUSTOMER_IDS_MAX);
}

export const CUSTOMER_AGGREGATE_FIELDS = ["totalOrders", "totalSpent", "returnRate"] as const;

const STRING_FIELDS: Record<string, number> = {
  name: 200,
  phone: 32,
  carrier: 100,
  avatar: 1000,
  email: 254,
  gender: 32,
  fbGlobalUid: 64,
  province: 200,
  district: 200,
  ward: 200,
  detailAddress: 500,
  fullAddress: 1000,
  badReportReason: 1000,
  notes: 5000,
};

// Fields that may be cleared to null; the rest default to "".
const NULLABLE_FIELDS = new Set([
  "phone",
  "email",
  "gender",
  "fbGlobalUid",
  "fullAddress",
  "badReportReason",
  "notes",
]);

export type CustomerPatchResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

/**
 * Validate a customer PATCH payload. Unknown fields and server-owned
 * aggregates are rejected (not silently stored); string fields must be
 * strings within length caps. Facebook URL fields are validated by the
 * route (needs the URL allowlist helper) and passed through here only
 * as bounded strings.
 */
export function sanitizeCustomerPatch(updates: unknown): CustomerPatchResult {
  if (!updates || typeof updates !== "object" || Array.isArray(updates)) {
    return { ok: false, error: "Dữ liệu cập nhật không hợp lệ" };
  }
  const input = updates as Record<string, unknown>;
  const data: Record<string, unknown> = {};

  for (const key of Object.keys(input)) {
    if ((CUSTOMER_AGGREGATE_FIELDS as readonly string[]).includes(key)) {
      return {
        ok: false,
        error: "Không thể tự sửa tổng số đơn/tổng chi tiêu/tỷ lệ hoàn của khách",
      };
    }
    if (key === "fbProfileUrl" || key === "fbThreadUrl") {
      const value = input[key];
      if (value !== null && value !== undefined && value !== "") {
        if (typeof value !== "string" || value.length > 500) {
          return { ok: false, error: "Link Facebook không hợp lệ" };
        }
      }
      data[key] = value || null;
      continue;
    }
    if (key === "dob") {
      const value = input[key];
      if (!value) {
        data.dob = null;
      } else {
        const date = new Date(value as string);
        if (typeof value !== "string" || Number.isNaN(date.getTime())) {
          return { ok: false, error: "Ngày sinh không hợp lệ" };
        }
        data.dob = date;
      }
      continue;
    }
    if (key === "isBlacklisted") {
      if (typeof input[key] !== "boolean") {
        return { ok: false, error: "Trạng thái chặn khách không hợp lệ" };
      }
      data.isBlacklisted = input[key];
      continue;
    }
    const maxLength = STRING_FIELDS[key];
    if (maxLength === undefined) {
      return { ok: false, error: `Trường không được phép cập nhật: ${key}` };
    }
    const value = input[key];
    if (value === null || value === undefined || value === "") {
      data[key] = NULLABLE_FIELDS.has(key) ? null : "";
      continue;
    }
    if (typeof value !== "string") {
      return { ok: false, error: `Trường ${key} phải là văn bản` };
    }
    if (value.length > maxLength) {
      return { ok: false, error: `Trường ${key} quá dài` };
    }
    data[key] = value;
  }

  if (typeof data.name === "string" && !data.name.trim()) {
    return { ok: false, error: "Tên khách không được để trống" };
  }
  return { ok: true, data };
}
