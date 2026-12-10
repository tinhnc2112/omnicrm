import { NextRequest, NextResponse } from "next/server";
import {
  getProducts,
  getProductById,
  saveProduct,
  deleteProductById,
} from "@/lib/dataStorage";
import { getPrisma } from "@/lib/prisma";
import { Product } from "@/types";

// Luu tung san pham: POST/PUT chi ghi dung san pham do (diff phia
// server trong saveProduct), khong con doc + ghi lai toan bo danh muc
// nhu saveProducts truoc day. DELETE chi doc dung san pham can xoa.

export async function GET() {
  const products = await getProducts();
  return NextResponse.json({ success: true, data: products });
}

function badRequest(error: string) {
  return NextResponse.json({ success: false, error }, { status: 400 });
}

/** So huu han >= 0; undefined thi dung fallback; khong hop le tra null. */
function nonNegativeNumber(value: unknown, fallback: number): number | null {
  if (value === undefined || value === null) return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function validateVariants(variants: unknown): string | null {
  if (variants === undefined) return null;
  if (!Array.isArray(variants)) return "Danh sách phiên bản không hợp lệ.";
  const ids = new Set<string>();
  for (const v of variants) {
    if (!v || typeof v !== "object") return "Phiên bản sản phẩm không hợp lệ.";
    const variant = v as Record<string, unknown>;
    if (typeof variant.id !== "string" || !variant.id.trim()) {
      return "Phiên bản sản phẩm thiếu mã.";
    }
    if (ids.has(variant.id)) return "Phiên bản sản phẩm bị trùng mã.";
    ids.add(variant.id);
    if (
      variant.availableStock !== undefined &&
      (!Number.isInteger(Number(variant.availableStock)) || Number(variant.availableStock) < 0)
    ) {
      return "Tồn có thể bán của phiên bản phải là số nguyên không âm.";
    }
    if (nonNegativeNumber(variant.price, 0) === null) {
      return "Giá phiên bản không hợp lệ.";
    }
    if (
      variant.stock !== undefined &&
      (!Number.isInteger(Number(variant.stock)) || Number(variant.stock) < 0)
    ) {
      return "Tồn kho phiên bản phải là số nguyên không âm.";
    }
    if (variant.stockByWarehouse !== undefined) {
      if (
        !variant.stockByWarehouse ||
        typeof variant.stockByWarehouse !== "object" ||
        Array.isArray(variant.stockByWarehouse)
      ) {
        return "Tồn kho theo kho không hợp lệ.";
      }
      for (const qty of Object.values(variant.stockByWarehouse as Record<string, unknown>)) {
        if (!Number.isInteger(Number(qty)) || Number(qty) < 0) {
          return "Tồn kho theo kho phải là số nguyên không âm.";
        }
      }
    }
  }
  return null;
}

async function resolveWarehouse(warehouseId: unknown) {
  const prisma = getPrisma();
  if (typeof warehouseId === "string" && warehouseId) {
    const found = await prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { id: true, name: true },
    });
    if (found) return found;
  }
  return (
    (await prisma.warehouse.findFirst({
      where: { isDefault: true },
      select: { id: true, name: true },
    })) ||
    (await prisma.warehouse.findFirst({ select: { id: true, name: true } }))
  );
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

    if (!name || typeof name !== "string" || !name.trim()) {
      return badRequest("Tên sản phẩm không được để trống");
    }
    const variantError = validateVariants(variants);
    if (variantError) return badRequest(variantError);
    const finalPrice = nonNegativeNumber(basePrice ?? price, 0);
    const finalCostPrice = nonNegativeNumber(costPrice, 0);
    const initialStock = nonNegativeNumber(stock, 0);
    if (finalPrice === null || finalCostPrice === null || initialStock === null) {
      return badRequest("Giá / tồn kho sản phẩm không hợp lệ.");
    }
    if (!Number.isInteger(initialStock)) {
      return badRequest("Tồn kho phải là số nguyên không âm.");
    }

    const targetWh = await resolveWarehouse(warehouseId);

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

    await saveProduct(newProduct);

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

    if (!id || typeof id !== "string") {
      return badRequest("Thiếu ID sản phẩm");
    }
    const variantError = validateVariants(variants);
    if (variantError) return badRequest(variantError);

    const prod = await getProductById(id);
    if (!prod) {
      return NextResponse.json({ success: false, error: "Không tìm thấy sản phẩm" }, { status: 404 });
    }

    const finalPrice = nonNegativeNumber(basePrice ?? price, prod.basePrice);
    const finalCostPrice = nonNegativeNumber(costPrice, prod.costPrice ?? 0);
    const finalStock = nonNegativeNumber(stock, prod.availableStock);
    if (finalPrice === null || finalCostPrice === null || finalStock === null) {
      return badRequest("Giá / tồn kho sản phẩm không hợp lệ.");
    }
    if (!Number.isInteger(finalStock)) {
      return badRequest("Tồn kho phải là số nguyên không âm.");
    }

    const updated: Product = {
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
      costPrice: finalCostPrice,
      availableStock: finalStock,
      // stock gui len la ton co the ban; giu phan reserved
      // (physical - available) thay vi reset physical = available.
      physicalStock: Math.max(
        finalStock,
        (prod.physicalStock ?? prod.availableStock) + (finalStock - prod.availableStock)
      ),
      weightGrams: weightGrams !== undefined ? Number(weightGrams) : prod.weightGrams,
      image: image !== undefined ? image : prod.image,
      variants: Array.isArray(variants) ? variants : prod.variants,
      warehouseId: warehouseId || prod.warehouseId,
      minStockAlert: minStockAlert !== undefined ? Number(minStockAlert) : prod.minStockAlert,
      allowNegativeStock: allowNegativeStock !== undefined ? Boolean(allowNegativeStock) : prod.allowNegativeStock,
      description: description !== undefined ? description : prod.description,
      status: status || prod.status,
    };

    await saveProduct(updated);
    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return badRequest("Thiếu ID sản phẩm cần xóa");
    }

    const prisma = getPrisma();
    const existing = await prisma.product.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Không tìm thấy sản phẩm" }, { status: 404 });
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
