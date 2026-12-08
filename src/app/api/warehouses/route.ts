import { NextRequest, NextResponse } from "next/server";
import { getWarehouses } from "@/lib/dataStorage";
import { getPrisma } from "@/lib/prisma";
import { toWarehouse } from "@/lib/mappers";

const ALLOWED_FIELDS = ["name","code","address","detailAddress","province","district","ward","phone","isDefault","isActive"] as const;
function cleanString(value: unknown, max = 300): string | undefined {
  return typeof value === "string" ? value.trim().slice(0, max) : undefined;
}
function parseWarehouseInput(body: any) {
  const input: Record<string, any> = {};
  for (const field of ALLOWED_FIELDS) if (body?.[field] !== undefined) input[field] = body[field];
  const name = cleanString(input.name, 160);
  const codeRaw = cleanString(input.code, 40);
  const code = codeRaw ? codeRaw.toUpperCase().replace(/\s+/g, "-") : undefined;
  const detailAddress = cleanString(input.detailAddress ?? input.address, 300);
  const province = cleanString(input.province, 120);
  const district = cleanString(input.district, 120);
  const ward = cleanString(input.ward, 120);
  const phone = cleanString(input.phone, 30);
  if (phone && !/^[0-9+\s().-]{8,20}$/.test(phone)) return { error: "Số điện thoại kho không hợp lệ" } as const;
  if (input.isDefault !== undefined && typeof input.isDefault !== "boolean") return { error: "Trạng thái kho mặc định không hợp lệ" } as const;
  if (input.isActive !== undefined && typeof input.isActive !== "boolean") return { error: "Trạng thái hoạt động của kho không hợp lệ" } as const;
  return { data: {
    ...(name !== undefined ? { name } : {}),
    ...(code !== undefined ? { code } : {}),
    ...(detailAddress !== undefined ? { detailAddress } : {}),
    ...(province !== undefined ? { province } : {}),
    ...(district !== undefined ? { district } : {}),
    ...(ward !== undefined ? { ward } : {}),
    ...(phone !== undefined ? { phone } : {}),
    ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  } } as const;
}
async function assertUniqueCode(tx: any, code: string, excludeId?: string) {
  const rows = await tx.warehouse.findMany({ select: { id: true, code: true } });
  return !rows.some((w: any) => w.id !== excludeId && String(w.code || "").trim().toUpperCase() === code);
}
export async function GET() {
  return NextResponse.json({ success: true, data: await getWarehouses() });
}
export async function POST(req: NextRequest) {
  try {
    const parsed = parseWarehouseInput(await req.json().catch(() => ({})));
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    const data = parsed.data;
    if (!data.name) return NextResponse.json({ success: false, error: "Tên kho không được để trống" }, { status: 400 });
    const code = data.code || data.name.slice(0, 3).toUpperCase();
    const created = await getPrisma().$transaction(async (tx: any) => {
      if (!(await assertUniqueCode(tx, code))) throw Object.assign(new Error("Mã kho đã tồn tại"), { status: 409 });
      const count = await tx.warehouse.count();
      const isDefault = count === 0 ? true : Boolean(data.isDefault);
      if (isDefault) await tx.warehouse.updateMany({ data: { isDefault: false } });
      return tx.warehouse.create({ data: {
        id: `wh_${Date.now()}`, name: data.name, code, phone: data.phone || "",
        province: data.province || "", district: data.district || "", ward: data.ward || "",
        detailAddress: data.detailAddress || "", isDefault, isActive: data.isActive !== false,
      } });
    });
    return NextResponse.json({ success: true, data: toWarehouse(created) });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || "Không tạo được kho hàng" }, { status: error.status || 500 });
  }
}
async function updateWarehouse(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) return NextResponse.json({ success: false, error: "Thiếu ID kho" }, { status: 400 });
    const parsed = parseWarehouseInput(body);
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    const data = parsed.data;
    if (data.name !== undefined && !data.name) return NextResponse.json({ success: false, error: "Tên kho không được để trống" }, { status: 400 });
    if (data.code !== undefined && !data.code) return NextResponse.json({ success: false, error: "Mã kho không được để trống" }, { status: 400 });
    const updated = await getPrisma().$transaction(async (tx: any) => {
      const current = await tx.warehouse.findUnique({ where: { id } });
      if (!current) throw Object.assign(new Error("Không tìm thấy kho hàng"), { status: 404 });
      if (data.code && !(await assertUniqueCode(tx, data.code, id))) throw Object.assign(new Error("Mã kho đã tồn tại"), { status: 409 });
      const all = await tx.warehouse.findMany({ orderBy: { createdAt: "asc" } });
      if (data.isDefault === false && current.isDefault && all.length <= 1) throw Object.assign(new Error("Không thể bỏ kho mặc định duy nhất"), { status: 400 });
      if (data.isActive === false && current.isDefault && all.length <= 1) throw Object.assign(new Error("Không thể ngừng hoạt động kho mặc định duy nhất"), { status: 400 });
      const next = await tx.warehouse.update({ where: { id }, data });
      if (data.isDefault === true) {
        await tx.warehouse.updateMany({ where: { id: { not: id } }, data: { isDefault: false } });
        return next;
      }
      if ((data.isDefault === false || data.isActive === false) && current.isDefault) {
        const replacement = all.find((w: any) => w.id !== id && w.isActive !== false) || all.find((w: any) => w.id !== id);
        if (replacement) {
          await tx.warehouse.update({ where: { id: replacement.id }, data: { isDefault: true, isActive: true } });
          return tx.warehouse.update({ where: { id }, data: { isDefault: false } });
        }
      }
      return next;
    });
    return NextResponse.json({ success: true, data: toWarehouse(updated) });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || "Không sửa được kho hàng" }, { status: error.status || 500 });
  }
}
export async function PATCH(req: NextRequest) { return updateWarehouse(req); }
export async function PUT(req: NextRequest) { return updateWarehouse(req); }
export async function DELETE(req: NextRequest) {
  try {
    const id = new URL(req.url).searchParams.get("id")?.trim();
    if (!id) return NextResponse.json({ success: false, error: "Thiếu ID kho cần xóa" }, { status: 400 });
    const result = await getPrisma().$transaction(async (tx: any) => {
      const current = await tx.warehouse.findUnique({ where: { id } });
      if (!current) throw Object.assign(new Error("Không tìm thấy kho hàng"), { status: 404 });
      const all = await tx.warehouse.findMany({ orderBy: { createdAt: "asc" } });
      if (all.length <= 1) throw Object.assign(new Error("Không thể xóa kho mặc định duy nhất. Hãy tạo kho khác và chuyển mặc định trước."), { status: 400 });
      const [orderCount, inventoryCount, channelCount] = await Promise.all([
        tx.order.count({ where: { warehouseId: id } }),
        tx.productInventory.count({ where: { warehouseId: id } }),
        tx.channel.count({ where: { warehouseId: id } }),
      ]);
      if (orderCount > 0 || inventoryCount > 0 || channelCount > 0) {
        throw Object.assign(new Error(`Không thể xóa kho đang có ${orderCount} đơn, ${inventoryCount} dòng tồn kho và ${channelCount} kênh liên kết. Hãy chuyển dữ liệu sang kho khác trước.`), { status: 409 });
      }
      await tx.warehouse.delete({ where: { id } });
      let newDefault = null;
      if (current.isDefault) {
        const replacement = all.find((w: any) => w.id !== id && w.isActive !== false) || all.find((w: any) => w.id !== id);
        if (replacement) newDefault = await tx.warehouse.update({ where: { id: replacement.id }, data: { isDefault: true, isActive: true } });
      }
      return { newDefault };
    });
    return NextResponse.json({ success: true, message: "Đã xóa kho hàng", newDefault: result.newDefault ? toWarehouse(result.newDefault) : null });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || "Không xóa được kho hàng" }, { status: error.status || 500 });
  }
}
