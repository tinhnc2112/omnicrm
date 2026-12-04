import { NextRequest, NextResponse } from "next/server";
import { getWarehouses, saveWarehouses } from "@/lib/dataStorage";
import { Warehouse } from "@/types";

export async function GET() {
  const warehouses = await getWarehouses();
  return NextResponse.json({ success: true, data: warehouses });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, code, address, phone, isDefault } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Tên kho không được để trống" }, { status: 400 });
    }

    const current = await getWarehouses();
    const newWarehouse: Warehouse = {
      id: `wh_${Date.now()}`,
      name: name.trim(),
      code: (code || name.slice(0, 3)).toUpperCase().trim(),
      address: address ? address.trim() : "",
      phone: phone ? phone.trim() : "",
      isDefault: Boolean(isDefault),
      totalProducts: 0,
      totalStock: 0,
    };

    if (newWarehouse.isDefault) {
      current.forEach((w) => (w.isDefault = false));
    } else if (current.length === 0) {
      newWarehouse.isDefault = true;
    }

    current.push(newWarehouse);
    await saveWarehouses(current);

    return NextResponse.json({ success: true, data: newWarehouse });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, name, code, address, phone, isDefault } = body;

    if (!id) {
      return NextResponse.json({ error: "Thiếu ID kho" }, { status: 400 });
    }

    const current = await getWarehouses();
    const index = current.findIndex((w) => w.id === id);
    if (index === -1) {
      return NextResponse.json({ error: "Không tìm thấy kho hàng" }, { status: 404 });
    }

    if (isDefault) {
      current.forEach((w) => (w.isDefault = false));
    }

    current[index] = {
      ...current[index],
      name: name ? name.trim() : current[index].name,
      code: code ? code.trim() : current[index].code,
      address: address !== undefined ? address.trim() : current[index].address,
      phone: phone !== undefined ? phone.trim() : current[index].phone,
      isDefault: isDefault !== undefined ? Boolean(isDefault) : current[index].isDefault,
    };

    await saveWarehouses(current);
    return NextResponse.json({ success: true, data: current[index] });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Thiếu ID kho cần xóa" }, { status: 400 });
    }

    const current = await getWarehouses();
    const filtered = current.filter((w) => w.id !== id);
    await saveWarehouses(filtered);

    return NextResponse.json({ success: true, message: "Đã xóa kho hàng" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
