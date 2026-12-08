import crypto from "crypto";
import type { NextRequest } from "next/server";

function timingSafeEqualText(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Cron endpoints are fail-closed. User-Agent is client-controlled and is
 * never accepted as proof that Vercel Cron made the request.
 */
export function isCronAuthorized(req: NextRequest, pullSecret?: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get("authorization") || "";
  if (secret && timingSafeEqualText(auth, `Bearer ${secret}`)) return true;

  const expectedPullSecret = pullSecret?.trim();
  const pullHeader = req.headers.get("x-pull-secret") || "";
  return !!expectedPullSecret && timingSafeEqualText(pullHeader, expectedPullSecret);
}
