// Durable SPX push attempt log (AppConfig, one key per order).
// Vercel Hobby runtime logs expire after 1 hour, so a failed push used
// to lose its exact error/step before anyone could investigate (order
// 0129, 15/12/2026). Every create attempt now records step timings and
// the classified error here; no phone/address/cookie is stored.
import { classifySpxPushError, scrubSpxPushMessage } from "./spxPushErrors";

export interface SpxPushAttempt {
  at: string;
  result: "success" | "failed" | "uncertain" | "reconciled";
  durationMs: number;
  steps: Record<string, number>;
  category?: string;
  code?: string;
  retcode?: number;
  step?: string;
  message?: string;
  trackingNo?: string;
  // Service choices sent with this attempt, so a rejection can be
  // attributed to partial delivery / mutual check without guessing
  // (order 0132, 17/12/2026: journal did not record the tick).
  allowPartialDelivery?: boolean;
  allowMutualCheck?: boolean;
}

export const SPX_PUSH_ATTEMPT_LIMIT = 10;

export function spxPushAttemptKey(orderId: string): string {
  return `spx_push_attempts:${orderId}`;
}

export function parseSpxPushAttempts(raw: string | null | undefined): SpxPushAttempt[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendSpxPushAttempt(
  existing: SpxPushAttempt[],
  attempt: SpxPushAttempt
): SpxPushAttempt[] {
  return [...existing, attempt].slice(-SPX_PUSH_ATTEMPT_LIMIT);
}

export function buildSpxPushAttempt(input: {
  startedAt: number;
  steps: Record<string, number>;
  error?: unknown;
  trackingNo?: string;
  reconciled?: boolean;
  allowPartialDelivery?: boolean;
  allowMutualCheck?: boolean;
}): SpxPushAttempt {
  const base: SpxPushAttempt = {
    at: new Date(input.startedAt).toISOString(),
    result: input.reconciled ? "reconciled" : input.error ? "failed" : "success",
    durationMs: Math.max(0, Date.now() - input.startedAt),
    steps: { ...input.steps },
    ...(input.trackingNo ? { trackingNo: input.trackingNo } : {}),
    ...(input.allowPartialDelivery !== undefined
      ? { allowPartialDelivery: input.allowPartialDelivery }
      : {}),
    ...(input.allowMutualCheck !== undefined
      ? { allowMutualCheck: input.allowMutualCheck }
      : {}),
  };
  if (input.error) {
    const c = classifySpxPushError(input.error);
    base.result = c.uncertain ? "uncertain" : "failed";
    base.category = c.category;
    base.code = c.code;
    if (c.retcode !== undefined) base.retcode = c.retcode;
    if (c.step) base.step = c.step;
    base.message = scrubSpxPushMessage(c.message).slice(0, 500);
  }
  return base;
}
