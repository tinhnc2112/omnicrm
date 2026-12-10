import { NextRequest, NextResponse } from "next/server";
import { parseOrdersQuery } from "@/lib/orderApi";
import { getOrdersSummary } from "@/lib/ordersSummary";

/**
 * GET /api/orders/summary?dateFrom&dateTo&recentLimit
 * Aggregate summary for dashboard/reports (groupBy/aggregate +
 * narrow recent select). Accepts the same filter params as
 * GET /api/orders; reconciliation always uses its COD
 * DELIVERED/PAID scope within those filters.
 */
export async function GET(req: NextRequest) {
  const query = parseOrdersQuery(req.nextUrl.searchParams);
  if (query.error) {
    return NextResponse.json({ success: false, error: query.error }, { status: 400 });
  }
  const recentRaw = Number(req.nextUrl.searchParams.get("recentLimit"));
  const recentLimit = Number.isInteger(recentRaw) ? recentRaw : 8;
  const data = await getOrdersSummary(query.where, recentLimit);
  return NextResponse.json({ success: true, data });
}
