import { NextRequest, NextResponse } from "next/server";
import { getStoredFacebookData, saveStoredFacebookData } from "@/lib/realConversationsStore";

export async function GET() {
  const store = getStoredFacebookData();
  return NextResponse.json({ success: true, customers: store.customers });
}

export async function PATCH(req: NextRequest) {
  try {
    const { id, updates } = await req.json();
    if (!id || !updates) {
      return NextResponse.json({ success: false, error: "Thiếu id hoặc updates" }, { status: 400 });
    }

    const store = getStoredFacebookData();
    const existing = store.customers[id] || {
      id,
      name: "Khách hàng Facebook",
      phone: "",
      carrier: "Khác",
      avatar: "",
      province: "",
      district: "",
      ward: "",
      detailAddress: "",
      fullAddress: "",
      totalOrders: 0,
      totalSpent: 0,
      returnRate: 0,
      isBlacklisted: false,
    };

    store.customers[id] = { ...existing, ...updates };

    // Cập nhật tên hoặc sđt tương ứng trong conversations nếu có
    if (updates.name || updates.phone) {
      store.conversations = store.conversations.map((c) => {
        if (c.customerId === id) {
          return {
            ...c,
            customerName: updates.name ? updates.name : c.customerName,
            customerPhone: updates.phone !== undefined ? updates.phone : c.customerPhone,
          };
        }
        return c;
      });
    }

    saveStoredFacebookData(store);
    return NextResponse.json({ success: true, customer: store.customers[id] });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
