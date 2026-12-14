import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { toCustomer } from "@/lib/mappers";
import { validateFacebookProfileUrl, isValidEntityId } from "@/lib/securityUtils";
import {
  parseCustomerIds,
  parsePagination,
  sanitizeCustomerPatch,
} from "@/lib/customerApiLogic";

// Only the fields toCustomer() exposes; never ship whole rows.
const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  carrier: true,
  avatar: true,
  email: true,
  dob: true,
  gender: true,
  fbUserPsid: true,
  fbGlobalUid: true,
  fbProfileUrl: true,
  fbThreadUrl: true,
  zaloUserId: true,
  province: true,
  district: true,
  ward: true,
  detailAddress: true,
  fullAddress: true,
  totalOrders: true,
  totalSpent: true,
  returnRate: true,
  returnHistory: {
    select: {
      id: true,
      orderId: true,
      orderCode: true,
      trackingCode: true,
      status: true,
      returnedAt: true,
      reason: true,
      source: true,
      createdAt: true,
    },
    orderBy: { returnedAt: "desc" },
    take: 20,
  },
  isBlacklisted: true,
  badReportReason: true,
  notes: true,
} as const;

/**
 * GET /api/customers?limit=200&offset=0&q=... | ?ids=id1,id2
 * Bounded page (limit clamped server-side) instead of the whole table.
 * Response keeps the legacy { customers: {id: customer} } shape and
 * adds pagination metadata.
 */
export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    const { limit, offset } = parsePagination(params);
    const ids = parseCustomerIds(params);
    const q = (params.get("q") || "").trim().slice(0, 100);

    const where: Record<string, unknown> = {};
    if (ids.length > 0) where.id = { in: ids };
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }

    const prisma = getPrisma();
    const [rows, total] = await Promise.all([
      prisma.customer.findMany({
        where: where as never,
        select: CUSTOMER_SELECT,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
      }),
      prisma.customer.count({ where: where as never }),
    ]);
    const customers: Record<string, ReturnType<typeof toCustomer>> = {};
    for (const row of rows) customers[row.id] = toCustomer(row);
    return NextResponse.json({
      success: true,
      customers,
      pagination: {
        total,
        limit,
        offset,
        hasMore: offset + rows.length < total,
      },
    });
  } catch (error) {
    console.error("Lỗi tải danh sách khách hàng:", error);
    return NextResponse.json(
      { success: false, error: "Không tải được danh sách khách hàng." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const id = body?.id;
    if (!isValidEntityId(id) || !body?.updates) {
      return NextResponse.json(
        { success: false, error: "Thiếu id hoặc updates hợp lệ" },
        { status: 400 }
      );
    }
    const sanitized = sanitizeCustomerPatch(body.updates);
    if (!sanitized.ok) {
      return NextResponse.json({ success: false, error: sanitized.error }, { status: 400 });
    }
    const data: Record<string, unknown> = { ...sanitized.data };
    for (const field of ["fbProfileUrl", "fbThreadUrl"] as const) {
      if (data[field]) {
        const validated = validateFacebookProfileUrl(data[field]);
        if (!validated) {
          return NextResponse.json(
            {
              success: false,
              error:
                field === "fbProfileUrl"
                  ? "Link Facebook không hợp lệ"
                  : "Link hội thoại Facebook không hợp lệ",
            },
            { status: 400 }
          );
        }
        data[field] = validated;
      }
    }

    const prisma = getPrisma();
    const existing = await prisma.customer.findUnique({
      where: { id },
      select: { id: true },
    });
    // Tên/địa chỉ hiển thị của hội thoại đọc từ bảng Customer qua mapper
    // nên chỉ cần cập nhật Customer — không cần sửa từng hội thoại.
    // Tổng hợp (totalOrders/totalSpent/returnRate) do server tính,
    // client không ghi được (sanitizeCustomerPatch đã chặn).
    const customer = existing
      ? await prisma.customer.update({
          where: { id },
          data: data as never,
          select: CUSTOMER_SELECT,
        })
      : await prisma.customer.create({
          data: {
            id,
            name: "Khách hàng Facebook",
            carrier: "Khác",
            avatar: "",
            province: "",
            district: "",
            ward: "",
            detailAddress: "",
            ...data,
          } as never,
          select: CUSTOMER_SELECT,
        });

    return NextResponse.json({ success: true, customer: toCustomer(customer) });
  } catch (error) {
    console.error("Lỗi cập nhật khách hàng:", error);
    return NextResponse.json(
      { success: false, error: "Không cập nhật được khách hàng." },
      { status: 500 }
    );
  }
}
