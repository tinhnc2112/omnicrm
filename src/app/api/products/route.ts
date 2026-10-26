import { NextRequest, NextResponse } from "next/server";
import { getProducts, saveProducts, getWarehouses, saveWarehouses } from "@/lib/dataStorage";
import { Product } from "@/types";

export async function GET() {
  const products = getProducts();
  return NextResponse.json({ success: true, data: products });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, sku, basePrice, price, category, unit, stock, warehouseId } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Tên sản phẩm không được để trống" }, { status: 400 });
    }

    const current = getProducts();
    const initialStock = Number(stock) || 0;
    const finalPrice = Number(basePrice ?? price) || 0;

    const newProduct: Product = {
      id: `prod_${Date.now()}`,
      name: name.trim(),
      sku: (sku || `SKU-${Date.now().toString().slice(-6)}`).toUpperCase().trim(),
      category: category ? category.trim() : "Mặc định",
      basePrice: finalPrice,
      unit: unit || "cái",
      image: "",
      weightGrams: 100,
      variants: [],
      availableStock: initialStock,
      physicalStock: initialStock,
    };

    current.unshift(newProduct);
    saveProducts(current);

    return NextResponse.json({ success: true, data: newProduct });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, name, sku, basePrice, price, category, unit, stock } = body;

    if (!id) {
      return NextResponse.json({ error: "Thiếu ID sản phẩm" }, { status: 400 });
    }

    const current = getProducts();
    const index = current.findIndex((p) => p.id === id);
    if (index === -1) {
      return NextResponse.json({ error: "Không tìm thấy sản phẩm" }, { status: 404 });
    }

    const prod = current[index];
    const finalPrice = Number(basePrice ?? price ?? prod.basePrice) || 0;
    const finalStock = stock !== undefined ? Number(stock) : prod.availableStock;

    current[index] = {
      ...prod,
      name: name ? name.trim() : prod.name,
      sku: sku ? sku.trim().toUpperCase() : prod.sku,
      category: category ? category.trim() : prod.category,
      unit: unit ? unit.trim() : prod.unit,
      basePrice: finalPrice,
      availableStock: finalStock,
      physicalStock: finalStock,
    };

    saveProducts(current);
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
      return NextResponse.json({ error: "Thiếu ID sản phẩm cần xóa" }, { status: 400 });
    }

    const current = getProducts();
    const filtered = current.filter((p) => p.id !== id);
    saveProducts(filtered);

    return NextResponse.json({ success: true, message: "Đã xóa sản phẩm" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
