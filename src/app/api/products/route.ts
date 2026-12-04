import { NextRequest, NextResponse } from "next/server";
import { getProducts, saveProducts, deleteProductById, getWarehouses, saveWarehouses } from "@/lib/dataStorage";
import { Product } from "@/types";

export async function GET() {
  const products = await getProducts();
  return NextResponse.json({ success: true, data: products });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      name,
      sku,
      barcode,
      category,
      basePrice,
      price,
      costPrice,
      unit,
      stock,
      weightGrams,
      image,
      variants,
      warehouseId,
      minStockAlert,
      allowNegativeStock,
      description,
      status,
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Tên sản phẩm không được để trống" }, { status: 400 });
    }

    const current = await getProducts();
    const warehouses = await getWarehouses();
    const targetWh = warehouses.find((w) => w.id === warehouseId) || warehouses[0];
    const initialStock = Number(stock) || 0;
    const finalPrice = Number(basePrice ?? price) || 0;
    const finalCostPrice = Number(costPrice) || 0;

    const newProduct: Product = {
      id: `prod_${Date.now()}`,
      name: name.trim(),
      sku: (sku || `SKU-${Date.now().toString().slice(-6)}`).toUpperCase().trim(),
      barcode: barcode ? barcode.trim() : "",
      category: category ? category.trim() : "Gia vị sấy lạnh",
      keyword: body.keyword || "",
      productType: body.productType || "Sản phẩm",
      material: body.material || "",
      tags: Array.isArray(body.tags) ? body.tags : [],
      supplier: body.supplier || "",
      importUrl: body.importUrl || "",
      bonusProduct: body.bonusProduct || "",
      internalNote: body.internalNote || "",
      pricingByWeight: Boolean(body.pricingByWeight),
      printStockOnBill: Boolean(body.printStockOnBill),
      hideOnBill: Boolean(body.hideOnBill),
      stockAlert: body.stockAlert !== undefined ? Boolean(body.stockAlert) : true,
      basePrice: finalPrice,
      costPrice: finalCostPrice,
      unit: unit || "hộp",
      image: image || "",
      weightGrams: Number(weightGrams) || 100,
      variants: Array.isArray(variants) ? variants : [],
      availableStock: initialStock,
      physicalStock: initialStock,
      shippingStock: 0,
      minStockAlert: Number(minStockAlert) || 5,
      allowNegativeStock: Boolean(allowNegativeStock),
      description: description || "",
      status: status || "ACTIVE",
      warehouseId: targetWh?.id || "wh_default",
      warehouseName: targetWh?.name || "Kho Tổng",
      createdAt: new Date().toISOString(),
    };

    current.unshift(newProduct);
    await saveProducts(current);

    return NextResponse.json({ success: true, data: newProduct });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      id,
      name,
      sku,
      barcode,
      category,
      basePrice,
      price,
      costPrice,
      unit,
      stock,
      weightGrams,
      image,
      variants,
      warehouseId,
      minStockAlert,
      allowNegativeStock,
      description,
      status,
    } = body;

    if (!id) {
      return NextResponse.json({ error: "Thiếu ID sản phẩm" }, { status: 400 });
    }

    const current = await getProducts();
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
      barcode: barcode !== undefined ? barcode.trim() : prod.barcode,
      category: category ? category.trim() : prod.category,
      keyword: body.keyword !== undefined ? body.keyword : prod.keyword,
      productType: body.productType !== undefined ? body.productType : prod.productType,
      material: body.material !== undefined ? body.material : prod.material,
      tags: Array.isArray(body.tags) ? body.tags : prod.tags,
      supplier: body.supplier !== undefined ? body.supplier : prod.supplier,
      importUrl: body.importUrl !== undefined ? body.importUrl : prod.importUrl,
      bonusProduct: body.bonusProduct !== undefined ? body.bonusProduct : prod.bonusProduct,
      internalNote: body.internalNote !== undefined ? body.internalNote : prod.internalNote,
      pricingByWeight: body.pricingByWeight !== undefined ? Boolean(body.pricingByWeight) : prod.pricingByWeight,
      printStockOnBill: body.printStockOnBill !== undefined ? Boolean(body.printStockOnBill) : prod.printStockOnBill,
      hideOnBill: body.hideOnBill !== undefined ? Boolean(body.hideOnBill) : prod.hideOnBill,
      stockAlert: body.stockAlert !== undefined ? Boolean(body.stockAlert) : prod.stockAlert,
      unit: unit ? unit.trim() : prod.unit,
      basePrice: finalPrice,
      costPrice: costPrice !== undefined ? Number(costPrice) : prod.costPrice,
      availableStock: finalStock,
      physicalStock: finalStock,
      weightGrams: weightGrams !== undefined ? Number(weightGrams) : prod.weightGrams,
      image: image !== undefined ? image : prod.image,
      variants: Array.isArray(variants) ? variants : prod.variants,
      warehouseId: warehouseId || prod.warehouseId,
      minStockAlert: minStockAlert !== undefined ? Number(minStockAlert) : prod.minStockAlert,
      allowNegativeStock: allowNegativeStock !== undefined ? Boolean(allowNegativeStock) : prod.allowNegativeStock,
      description: description !== undefined ? description : prod.description,
      status: status || prod.status,
    };

    await saveProducts(current);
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

    const current = await getProducts();
    if (!current.some((p) => p.id === id)) {
      return NextResponse.json({ error: "Không tìm thấy sản phẩm" }, { status: 404 });
    }

    // Xoa truc tiep (khong qua saveProducts): chan ro rang khi san pham da co
    // trong don hang thay vi tra 500 chung chung.
    const result = await deleteProductById(id);
    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.reason }, { status: 400 });
    }

    return NextResponse.json({ success: true, message: "Đã xóa sản phẩm" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
