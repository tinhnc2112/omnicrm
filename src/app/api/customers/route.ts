import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { toCustomer } from "@/lib/mappers";
import { validateFacebookProfileUrl } from "@/lib/securityUtils";

export async function GET() {
  const prisma = getPrisma();
  const rows = await prisma.customer.findMany({ orderBy: { updatedAt: "desc" } });
  const customers: Record<string, ReturnType<typeof toCustomer>> = {};
  for (const r of rows) customers[r.id] = toCustomer(r);
  return NextResponse.json({ success: true, customers });
}

export async function PATCH(req: NextRequest) {
  try {
    const { id, updates } = await req.json();
    if (!id || !updates) {
      return NextResponse.json({ success: false, error: "Thiếu id hoặc updates" }, { status: 400 });
    }

    const prisma = getPrisma();
    const existing = await prisma.customer.findUnique({ where: { id } });
    // Ten/dia chi hien thi cua hoi thoai doc tu bang Customer qua mapper
    // nen chi can cap nhat Customer — khong can sua tung hoi thoai.
    const data: any = {};
    if (updates.name !== undefined) data.name = updates.name;
    if (updates.phone !== undefined) data.phone = updates.phone || null;
    if (updates.carrier !== undefined) data.carrier = updates.carrier;
    if (updates.avatar !== undefined) data.avatar = updates.avatar;
    if (updates.email !== undefined) data.email = updates.email || null;
    if (updates.dob !== undefined) data.dob = updates.dob ? new Date(updates.dob) : null;
    if (updates.gender !== undefined) data.gender = updates.gender || null;
    if (updates.fbGlobalUid !== undefined) data.fbGlobalUid = updates.fbGlobalUid || null;
    if (updates.fbProfileUrl !== undefined) {
      data.fbProfileUrl = updates.fbProfileUrl
        ? validateFacebookProfileUrl(updates.fbProfileUrl)
        : null;
      if (updates.fbProfileUrl && !data.fbProfileUrl) {
        return NextResponse.json({ success: false, error: "Link Facebook không hợp lệ" }, { status: 400 });
      }
    }
    if (updates.fbThreadUrl !== undefined) {
      data.fbThreadUrl = updates.fbThreadUrl
        ? validateFacebookProfileUrl(updates.fbThreadUrl)
        : null;
      if (updates.fbThreadUrl && !data.fbThreadUrl) {
        return NextResponse.json({ success: false, error: "Link hội thoại Facebook không hợp lệ" }, { status: 400 });
      }
    }
    if (updates.province !== undefined) data.province = updates.province || "";
    if (updates.district !== undefined) data.district = updates.district || "";
    if (updates.ward !== undefined) data.ward = updates.ward || "";
    if (updates.detailAddress !== undefined) data.detailAddress = updates.detailAddress || "";
    if (updates.fullAddress !== undefined) data.fullAddress = updates.fullAddress || null;
    if (updates.totalOrders !== undefined) data.totalOrders = Number(updates.totalOrders) || 0;
    if (updates.totalSpent !== undefined) data.totalSpent = Number(updates.totalSpent) || 0;
    if (updates.returnRate !== undefined) data.returnRate = Number(updates.returnRate) || 0;
    if (updates.isBlacklisted !== undefined) data.isBlacklisted = !!updates.isBlacklisted;
    if (updates.badReportReason !== undefined) data.badReportReason = updates.badReportReason || null;
    if (updates.notes !== undefined) data.notes = updates.notes || null;

    let customer;
    if (existing) {
      customer = await prisma.customer.update({ where: { id }, data });
    } else {
      customer = await prisma.customer.create({
        data: {
          id,
          name: updates.name || "Khách hàng Facebook",
          phone: updates.phone || null,
          carrier: updates.carrier || "Khác",
          avatar: updates.avatar || "",
          province: updates.province || "",
          district: updates.district || "",
          ward: updates.ward || "",
          detailAddress: updates.detailAddress || "",
          fullAddress: updates.fullAddress || null,
          totalOrders: 0,
          totalSpent: 0,
          returnRate: 0,
          isBlacklisted: false,
          ...data,
        },
      });
    }

    return NextResponse.json({ success: true, customer: toCustomer(customer) });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
