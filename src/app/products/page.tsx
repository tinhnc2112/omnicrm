"use client";

import React, { useState } from "react";
import {
  Search,
  Plus,
  Trash2,
  Edit2,
  Package,
  Boxes,
  ArrowLeft,
  Upload,
  Check,
  AlertTriangle,
  ChevronRight,
  ChevronDown,
  Sparkles,
  Download,
  Filter,
  RotateCw,
  ArrowLeftRight,
  Settings,
  HelpCircle,
  Pencil,
  Image as ImageIcon,
  X,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { Product, ProductVariant, Warehouse } from "@/types";
import { TransferStockModal, TransferLine } from "@/components/products/TransferStockModal";

function ToggleSwitch({
  checked,
  onChange,
  label,
  extra,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex items-center space-x-2 select-none">
      <div
        onClick={() => onChange(!checked)}
        className={`w-8 h-4 flex items-center rounded-full p-0.5 cursor-pointer transition-colors duration-200 ${
          checked ? "bg-[#0071E3] justify-end" : "bg-zinc-300 justify-start"
        }`}
      >
        <div className="w-3 h-3 rounded-full bg-white shadow-none" />
      </div>
      <span
        onClick={() => onChange(!checked)}
        className="text-xs text-[#424245] font-normal cursor-pointer"
      >
        {label}
      </span>
      {extra}
    </div>
  );
}

export default function ProductsPage() {
  const { products, warehouses, createProduct, deleteProduct, createWarehouse, updateWarehouse, deleteWarehouse, fetchProducts } = useCrmStore(
    useShallow((s) => ({ products: s.products, warehouses: s.warehouses, createProduct: s.createProduct, deleteProduct: s.deleteProduct, createWarehouse: s.createWarehouse, updateWarehouse: s.updateWarehouse, deleteWarehouse: s.deleteWarehouse, fetchProducts: s.fetchProducts }))
  );

  const [activeTab, setActiveTab] = useState<"PRODUCTS" | "WAREHOUSES">("PRODUCTS");
  const [filterStockStatus, setFilterStockStatus] = useState<"ALL" | "OUT_OF_STOCK" | "LOW_STOCK">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);

  // Chuyển kho: mẫu mã đang được chọn trong bảng mẫu mã + modal chuyển kho
  const [selectedVariantIds, setSelectedVariantIds] = useState<string[]>([]);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);

  // Mode: "LIST" hoặc "CREATE"
  const [viewMode, setViewMode] = useState<"LIST" | "CREATE">("LIST");
  const [editingProductId, setEditingProductId] = useState<string | null>(null);

  // Form State: Màn hình Thêm Sản Phẩm / Chỉnh sửa sản phẩm
  const [form, setForm] = useState({
    name: "Rieng",
    sku: "RIENG",
    keyword: "",
    productType: "Sản phẩm",
    barcode: "",
    category: "Gia vị sấy lạnh",
    tags: [] as string[],
    warehouseIds: ["Kho gia vị 1"],
    supplier: "",
    importUrl: "",
    bonusProduct: "",
    internalNote: "",
    material: "",
    pricingByWeight: false,
    allowNegativeStock: true,
    printStockOnBill: false,
    hideOnBill: false,
    stockAlert: true,
    description: "",
    unit: "hộp",
    weightGrams: 100,
    basePrice: 55000,
    costPrice: 10000,
    initialStock: 843,
    minStockAlert: 10,
    image: "",
    hasVariants: true,
    variants: [
      {
        id: "var_r1",
        name: "R1",
        sku: "R1",
        barcode: "2-1",
        costPrice: 10000,
        price: 55000,
        weightGrams: 100,
        totalImport: 1000,
        availableStock: 843,
        stock: 843,
        incomingStock: 0,
        returningStock: 0,
        dimensions: "0 x 0 x 0",
        active: true,
      },
      {
        id: "var_r2",
        name: "R2",
        sku: "R2",
        barcode: "2-2",
        costPrice: 20000,
        price: 66000,
        weightGrams: 200,
        totalImport: 1000,
        availableStock: 951,
        stock: 951,
        incomingStock: 0,
        returningStock: 0,
        dimensions: "0 x 0 x 0",
        active: true,
      },
    ] as ProductVariant[],
  });

  const [autoGenSku, setAutoGenSku] = useState(true);
  const [variantSearch, setVariantSearch] = useState("");

  // Warehouse Modal State
  const [isWarehouseModalOpen, setIsWarehouseModalOpen] = useState(false);
  const [editingWarehouseId, setEditingWarehouseId] = useState<string | null>(null);
  const [whForm, setWhForm] = useState({
    name: "",
    code: "",
    address: "",
    province: "",
    district: "",
    ward: "",
    phone: "",
    isDefault: false,
    isActive: true,
  });
  const [whSaving, setWhSaving] = useState(false);
  const [whError, setWhError] = useState("");

  const [notification, setNotification] = useState<string | null>(null);

  const resetForm = () => {
    setForm({
      name: "",
      sku: "",
      keyword: "",
      productType: "Sản phẩm",
      barcode: "",
      category: "Gia vị sấy lạnh",
      tags: [],
      warehouseIds: [warehouses[0]?.name || "Kho gia vị 1"],
      supplier: "",
      importUrl: "",
      bonusProduct: "",
      internalNote: "",
      material: "",
      pricingByWeight: false,
      allowNegativeStock: true,
      printStockOnBill: false,
      hideOnBill: false,
      stockAlert: true,
      description: "",
      unit: "hộp",
      weightGrams: 100,
      basePrice: 0,
      costPrice: 0,
      initialStock: 0,
      minStockAlert: 5,
      image: "",
      hasVariants: true,
      variants: [],
    });
    setEditingProductId(null);
  };

  const handleOpenCreate = () => {
    setEditingProductId(null);
    setSelectedVariantIds([]);
    setIsTransferModalOpen(false);
    setForm({
      name: "",
      sku: "",
      keyword: "",
      productType: "Sản phẩm",
      barcode: "",
      category: "",
      tags: [],
      warehouseIds: [warehouses[0]?.name || "Kho gia vị 1"],
      supplier: "",
      importUrl: "",
      bonusProduct: "",
      internalNote: "",
      material: "",
      pricingByWeight: false,
      allowNegativeStock: true,
      printStockOnBill: false,
      hideOnBill: false,
      stockAlert: true,
      description: "",
      unit: "hộp",
      weightGrams: 100,
      basePrice: 0,
      costPrice: 0,
      initialStock: 0,
      minStockAlert: 5,
      image: "",
      hasVariants: true,
      variants: [],
    });
    setViewMode("CREATE");
  };

  const handleOpenEdit = (p: Product) => {
    setEditingProductId(p.id);
    setSelectedVariantIds([]);
    setIsTransferModalOpen(false);
    const existingWarehouseName =
      p.warehouseName ||
      warehouses.find((w) => w.id === p.warehouseId)?.name ||
      "Kho gia vị 1";

    setForm({
      name: p.name || "",
      sku: p.sku || "",
      keyword: p.keyword || "",
      productType: p.productType || "Sản phẩm",
      barcode: p.barcode || "",
      category: p.category || "",
      tags: p.tags || [],
      warehouseIds: [existingWarehouseName],
      supplier: p.supplier || "",
      importUrl: p.importUrl || "",
      bonusProduct: p.bonusProduct || "",
      internalNote: p.internalNote || "",
      material: p.material || "",
      pricingByWeight: Boolean(p.pricingByWeight),
      allowNegativeStock: p.allowNegativeStock !== undefined ? Boolean(p.allowNegativeStock) : true,
      printStockOnBill: Boolean(p.printStockOnBill),
      hideOnBill: Boolean(p.hideOnBill),
      stockAlert: p.stockAlert !== undefined ? Boolean(p.stockAlert) : true,
      description: p.description || "",
      unit: p.unit || "hộp",
      weightGrams: p.weightGrams || 100,
      basePrice: p.basePrice || 0,
      costPrice: p.costPrice || 0,
      initialStock: p.availableStock || 0,
      minStockAlert: p.minStockAlert || 5,
      image: p.image || "",
      hasVariants: (p.variants && p.variants.length > 0) || false,
      variants:
        p.variants && p.variants.length > 0
          ? p.variants.map((v) => ({
              ...v,
              costPrice: v.costPrice ?? p.costPrice ?? 0,
              price: v.price ?? p.basePrice ?? 0,
              weightGrams: v.weightGrams ?? p.weightGrams ?? 100,
              totalImport: v.totalImport ?? 1000,
              availableStock: v.availableStock ?? v.stock ?? 0,
              stock: v.stock ?? 0,
              incomingStock: v.incomingStock ?? 0,
              returningStock: v.returningStock ?? 0,
              dimensions: v.dimensions || "0 x 0 x 0",
              active: v.active !== undefined ? v.active : true,
            }))
          : [],
    });
    setViewMode("CREATE");
  };

  const handleAddNewVariantRow = () => {
    const nextIdx = form.variants.length + 1;
    const parentCode = form.sku ? form.sku.trim().slice(0, 1).toUpperCase() : "R";
    const newSku = autoGenSku ? `${parentCode}${nextIdx}` : "";
    const newVar: ProductVariant = {
      id: `var_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: newSku || `Mẫu ${nextIdx}`,
      sku: newSku || `M-${nextIdx}`,
      barcode: `2-${nextIdx}`,
      costPrice: form.costPrice || 10000,
      price: form.basePrice || 55000,
      weightGrams: form.weightGrams || 100,
      totalImport: 1000,
      availableStock: 100,
      stock: 100,
      incomingStock: 0,
      returningStock: 0,
      dimensions: "0 x 0 x 0",
      active: true,
    };
    setForm((prev) => ({ ...prev, variants: [...prev.variants, newVar] }));
  };

  const handleSaveProduct = async (continueCreating: boolean = false) => {
    if (!form.name.trim()) {
      alert("Vui lòng nhập Tên sản phẩm");
      return;
    }

    try {
      const targetWarehouse =
        warehouses.find((w) => form.warehouseIds.includes(w.name)) || warehouses[0];

      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim() || `SKU-${Date.now().toString().slice(-6)}`,
        keyword: form.keyword,
        productType: form.productType,
        barcode: form.barcode.trim(),
        category: form.category || "Gia vị sấy lạnh",
        tags: form.tags,
        warehouseId: targetWarehouse?.id || "",
        warehouseName: targetWarehouse?.name || form.warehouseIds[0] || "Kho gia vị 1",
        supplier: form.supplier,
        importUrl: form.importUrl,
        bonusProduct: form.bonusProduct,
        internalNote: form.internalNote,
        material: form.material,
        pricingByWeight: form.pricingByWeight,
        allowNegativeStock: form.allowNegativeStock,
        printStockOnBill: form.printStockOnBill,
        hideOnBill: form.hideOnBill,
        stockAlert: form.stockAlert,
        description: form.description,
        unit: form.unit,
        weightGrams: Number(form.weightGrams) || 100,
        basePrice: form.variants[0]?.price || Number(form.basePrice) || 0,
        costPrice: form.variants[0]?.costPrice || Number(form.costPrice) || 0,
        image: form.image,
        variants: form.variants,
        stock:
          form.variants.length > 0
            ? form.variants.reduce((acc, v) => acc + (v.stock || 0), 0)
            : Number(form.initialStock) || 0,
      };

      if (editingProductId) {
        // Kiem tra ket qua that truoc khi bao "da cap nhat": truoc day fetch
        // PUT 500 van hien thong bao thanh cong (loi anh bao 03/12).
        const res = await fetch("/api/products", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingProductId, ...payload }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || j.success === false) {
          throw new Error(j.error || "Lưu sản phẩm thất bại");
        }
        setNotification(`Đã cập nhật sản phẩm "${form.name}"`);
      } else {
        const created = await createProduct(payload as any);
        if (!created) {
          throw new Error("Tạo sản phẩm thất bại");
        }
        setNotification(`Đã tạo thành công sản phẩm "${form.name}"`);
      }

      await fetchProducts();
      setTimeout(() => setNotification(null), 3500);

      if (continueCreating) {
        handleOpenCreate();
      } else {
        setViewMode("LIST");
      }
    } catch (e: any) {
      alert("Lỗi khi lưu sản phẩm: " + e.message);
    }
  };

  // Chuyển kho thật: trừ số lượng ở kho nguồn, cộng vào kho đích trong
  // stockByWarehouse của từng mẫu mã; tổng tồn kho của mẫu mã không đổi.
  // Lưu ngay bằng PUT /api/products (route lưu nguyên variants gửi lên).
  const handleTransferStock = async (targetWarehouseId: string, lines: TransferLine[]) => {
    if (!editingProductId) {
      throw new Error("Mở một sản phẩm để sửa trước khi chuyển kho.");
    }
    const sourceWarehouse =
      warehouses.find((w) => form.warehouseIds.includes(w.name)) || warehouses[0];
    const sourceId = sourceWarehouse?.id || "";

    const updatedVariants = form.variants.map((v) => {
      const line = lines.find((l) => l.variantId === v.id);
      if (!line || line.qty <= 0) return v;
      const byWh: Record<string, number> = { ...(v.stockByWarehouse || {}) };
      const sourceStock = byWh[sourceId] ?? v.stock ?? 0;
      if (line.qty > sourceStock) {
        throw new Error(`Mẫu ${v.sku || v.name} chỉ còn ${sourceStock} ở kho nguồn.`);
      }
      byWh[sourceId] = Math.max(0, sourceStock - line.qty);
      byWh[targetWarehouseId] = (byWh[targetWarehouseId] ?? 0) + line.qty;
      return { ...v, stockByWarehouse: byWh };
    });

    setForm({ ...form, variants: updatedVariants });
    const res = await fetch("/api/products", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editingProductId, variants: updatedVariants }),
    });
    const j = await res.json();
    if (!j.success) throw new Error(j.error || "Lưu thất bại");
    await fetchProducts();
    setSelectedVariantIds([]);
    const targetName = warehouses.find((w) => w.id === targetWarehouseId)?.name || "";
    setNotification(`Đã chuyển kho ${lines.length} mẫu mã sang ${targetName}`);
    setTimeout(() => setNotification(null), 3500);
  };

  const openCreateWarehouse = () => {
    setEditingWarehouseId(null);
    setWhError("");
    setWhForm({ name: "", code: "", address: "", province: "", district: "", ward: "", phone: "", isDefault: warehouses.length === 0, isActive: true });
    setIsWarehouseModalOpen(true);
  };

  const openEditWarehouse = (w: Warehouse) => {
    setEditingWarehouseId(w.id);
    setWhError("");
    setWhForm({
      name: w.name || "",
      code: w.code || "",
      address: w.address || "",
      province: w.province || "",
      district: w.district || "",
      ward: w.ward || "",
      phone: w.phone || "",
      isDefault: Boolean(w.isDefault),
      isActive: w.isActive !== false,
    });
    setIsWarehouseModalOpen(true);
  };

  const handleSaveWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whForm.name.trim()) { setWhError("Tên kho không được để trống"); return; }
    if (!whForm.code.trim()) { setWhError("Mã kho không được để trống"); return; }
    const duplicate = warehouses.some((w) => w.id !== editingWarehouseId && w.code.trim().toUpperCase() === whForm.code.trim().toUpperCase());
    if (duplicate) { setWhError("Mã kho đã tồn tại"); return; }
    setWhSaving(true);
    setWhError("");
    try {
      const payload = { ...whForm, name: whForm.name.trim(), code: whForm.code.trim().toUpperCase() };
      if (editingWarehouseId) {
        const result = await updateWarehouse(editingWarehouseId, payload);
        if (!result.ok) throw new Error(result.error || "Không sửa được kho hàng");
        setNotification("Đã cập nhật thông tin kho hàng!");
      } else {
        await createWarehouse(payload);
        setNotification("Đã thêm kho hàng mới thành công!");
      }
      setIsWarehouseModalOpen(false);
      setEditingWarehouseId(null);
      setTimeout(() => setNotification(null), 3000);
    } catch (err: any) {
      setWhError(err?.message || "Không lưu được kho hàng");
    } finally {
      setWhSaving(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    if (filterStockStatus === "OUT_OF_STOCK" && p.availableStock > 0) return false;
    if (filterStockStatus === "LOW_STOCK" && p.availableStock > (p.minStockAlert || 5)) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = p.name.toLowerCase().includes(q);
      const matchSku = p.sku.toLowerCase().includes(q);
      const matchBarcode = p.barcode?.toLowerCase().includes(q);
      return matchName || matchSku || matchBarcode;
    }
    return true;
  });

  const displayedVariants = form.variants.filter((v) => {
    if (!variantSearch.trim()) return true;
    const q = variantSearch.toLowerCase().trim();
    return (
      (v.sku && v.sku.toLowerCase().includes(q)) ||
      (v.name && v.name.toLowerCase().includes(q)) ||
      (v.barcode && v.barcode.toLowerCase().includes(q))
    );
  });

  // Sua mau ma theo id, khong theo index cua danh sach da loc
  // (displayedVariants) — index lech khi dang tim kiem se sua nham mau khac.
  const updateVariantById = (id: string, patch: Partial<ProductVariant>) => {
    setForm((prev) => ({
      ...prev,
      variants: prev.variants.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  // ==========================================
  // VIEW MODE: CREATE / EDIT PRODUCT (CHUẨN PANCAKE / POSCAKE)
  // ==========================================
  if (viewMode === "CREATE") {
    return (
      <div className="min-h-screen bg-[#f4f6f8] p-4 text-[#1D1D1F] text-[13px] space-y-4">
        {/* Top Header Bar */}
        <div className="flex items-center justify-between bg-white px-4 py-2.5 rounded-lg border border-[#D2D2D7]/90 shadow-none">
          <div className="flex items-center space-x-3">
            <button
              onClick={() => setViewMode("LIST")}
              className="flex items-center space-x-1.5 text-[#515154] hover:text-[#1D1D1F] text-[13px] font-medium cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Quay lại</span>
            </button>
            <span className="text-zinc-300">|</span>
            <div>
              <h1 className="text-[17px] font-medium text-[#1D1D1F]">
                {editingProductId ? "Chỉnh sửa sản phẩm" : "Thêm sản phẩm"}
              </h1>
              <p className="text-[13px] text-[#6E6E73] mt-0.5">Nhập thông tin sản phẩm, giá bán, giá vốn và mẫu mã trước khi lưu vào kho</p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setViewMode("LIST")}
              className="h-9 px-4 text-[13px] font-medium text-[#424245] bg-white hover:bg-white rounded-full border border-[#D2D2D7] transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              onClick={() => handleSaveProduct(false)}
              className="h-9 px-4 text-[13px] font-medium text-white bg-[#0071E3] hover:bg-[#0077ED] rounded-full transition-colors cursor-pointer shadow-none"
            >
              Lưu sản phẩm (F9)
            </button>
          </div>
        </div>

        {/* 2 Top Boxes Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Top Left Box: THÔNG TIN CƠ BẢN */}
          <div className="bg-white p-4 rounded-lg border border-[#D2D2D7]/90 shadow-none space-y-3.5">
            {/* Row 1: Mã sản phẩm * & Keyword */}
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-5">
                <label className="text-xs text-[#424245] block mb-1">
                  Mã sản phẩm <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                  placeholder="Mã sản phẩm"
                  className="w-full p-2 border border-zinc-300 rounded-md text-xs font-medium text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                />
              </div>
              <div className="col-span-7">
                <label className="text-xs text-[#424245] block mb-1">Keyword</label>
                <div className="relative">
                  <input
                    type="text"
                    value={form.keyword}
                    onChange={(e) => setForm({ ...form, keyword: e.target.value })}
                    placeholder="Keyword"
                    className="w-full p-2 pr-7 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                  />
                  <ChevronDown className="w-3.5 h-3.5 text-[#86868B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Row 2: Tên sản phẩm * & Loại hình sản phẩm */}
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-9">
                <label className="text-xs text-[#424245] block mb-1">
                  Tên sản phẩm <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Tên sản phẩm"
                  className="w-full p-2 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                />
              </div>
              <div className="col-span-3">
                <label className="text-xs text-[#424245] block mb-1">Loại hình sản phẩm</label>
                <div className="relative">
                  <select
                    value={form.productType}
                    onChange={(e) => setForm({ ...form, productType: e.target.value })}
                    className="w-full p-2 pr-7 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] bg-white appearance-none focus:outline-hidden focus:border-blue-500"
                  >
                    <option value="Sản phẩm">Sản phẩm</option>
                    <option value="Combo">Combo</option>
                    <option value="Dịch vụ">Dịch vụ</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[#86868B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Row 3: Mô tả */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-[#424245]">Mô tả</label>
                <button
                  type="button"
                  className="text-xs text-[#424245] hover:underline flex items-center space-x-0.5 cursor-pointer"
                >
                  <span>Sửa</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
              </div>
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={3}
                placeholder="Nhập mô tả"
                className="w-full p-2 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 resize-y"
              />
            </div>

            {/* Row 4: Ghi chú nội bộ */}
            <div>
              <label className="text-xs text-[#424245] block mb-1">Ghi chú nội bộ</label>
              <textarea
                value={form.internalNote}
                onChange={(e) => setForm({ ...form, internalNote: e.target.value })}
                rows={2}
                placeholder="Nhập ghi chú"
                className="w-full p-2 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 resize-y"
              />
            </div>

            {/* Row 5: Chất liệu */}
            <div>
              <label className="text-xs text-[#424245] block mb-1">Chất liệu</label>
              <div className="relative">
                <input
                  type="text"
                  value={form.material}
                  onChange={(e) => setForm({ ...form, material: e.target.value })}
                  placeholder="Chất liệu sản phẩm"
                  className="w-full p-2 pr-7 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                />
                <ChevronDown className="w-3.5 h-3.5 text-[#86868B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* Row 6: Toggles (2 columns) */}
            <div className="pt-2 grid grid-cols-2 gap-y-3 gap-x-4 border-t border-zinc-100">
              {/* Left Column Toggles */}
              <div className="space-y-2.5">
                <ToggleSwitch
                  checked={form.pricingByWeight}
                  onChange={(v) => setForm({ ...form, pricingByWeight: v })}
                  label="Tính tiền theo cân nặng"
                />
                <ToggleSwitch
                  checked={form.printStockOnBill}
                  onChange={(v) => setForm({ ...form, printStockOnBill: v })}
                  label="Cho tồn sản phẩm khi in"
                />
                <ToggleSwitch
                  checked={form.stockAlert}
                  onChange={(v) => setForm({ ...form, stockAlert: v })}
                  label="Cảnh báo hết hàng theo sản phẩm"
                  extra={
                    <div className="inline-flex items-center space-x-1 ml-1 text-[#86868B]">
                      <HelpCircle className="w-3.5 h-3.5 text-amber-500 cursor-pointer" />
                      <Pencil className="w-3 h-3 text-[#6E6E73] cursor-pointer" />
                    </div>
                  }
                />
              </div>

              {/* Right Column Toggles */}
              <div className="space-y-2.5">
                <ToggleSwitch
                  checked={form.allowNegativeStock}
                  onChange={(v) => setForm({ ...form, allowNegativeStock: v })}
                  label="Cho phép bán tồn kho âm"
                />
                <ToggleSwitch
                  checked={form.hideOnBill}
                  onChange={(v) => setForm({ ...form, hideOnBill: v })}
                  label="Ẩn sản phẩm khi in đơn"
                />
              </div>
            </div>
          </div>

          {/* Top Right Box: PHÂN LOẠI & THÔNG TIN BỔ SUNG */}
          <div className="bg-white p-4 rounded-lg border border-[#D2D2D7]/90 shadow-none space-y-3.5 flex flex-col justify-between">
            <div className="space-y-3.5">
              {/* Field 1: Danh mục */}
              <div>
                <label className="text-xs text-[#424245] block mb-1">Danh mục</label>
                <div className="relative">
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full p-2 pr-7 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] bg-white appearance-none focus:outline-hidden focus:border-blue-500"
                  >
                    <option value="">Chọn danh mục sản phẩm</option>
                    <option value="Gia vị sấy lạnh">Gia vị sấy lạnh</option>
                    <option value="Nông sản Kinh Môn">Nông sản Kinh Môn</option>
                    <option value="Combo tiết kiệm">Combo tiết kiệm</option>
                    <option value="Hàng mẫu / Quà tặng">Hàng mẫu / Quà tặng</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[#86868B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* Field 2: Thẻ */}
              <div>
                <label className="text-xs text-[#424245] block mb-1">Thẻ</label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Thẻ"
                    className="w-full p-2 pr-7 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                  />
                  <ChevronDown className="w-3.5 h-3.5 text-[#86868B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* Field 3: Kho thao tác */}
              <div>
                <label className="text-xs text-[#424245] block mb-1">Kho thao tác</label>
                <div className="relative flex items-center flex-wrap gap-1.5 p-1.5 border border-zinc-300 rounded-md min-h-[38px] bg-white">
                  {form.warehouseIds.map((whName, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center px-2 py-0.5 rounded text-xs bg-[#F5F5F7] text-[#424245] border border-[#D2D2D7]"
                    >
                      {whName}
                      <button
                        type="button"
                        onClick={() => {
                          setForm({
                            ...form,
                            warehouseIds: form.warehouseIds.filter((_, idx) => idx !== i),
                          });
                        }}
                        className="ml-1 text-[#86868B] hover:text-[#424245] font-medium"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <ChevronDown className="w-3.5 h-3.5 text-[#86868B] ml-auto mr-1 pointer-events-none" />
                </div>
              </div>

              {/* Field 4: Nhà cung cấp */}
              <div>
                <label className="text-xs text-[#424245] block mb-1">Nhà cung cấp</label>
                <div className="relative">
                  <input
                    type="text"
                    value={form.supplier}
                    onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                    placeholder="Chọn nhà cung cấp sản phẩm"
                    className="w-full p-2 pr-7 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                  />
                  <ChevronDown className="w-3.5 h-3.5 text-[#86868B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            <div className="space-y-3.5 pt-2 border-t border-zinc-100">
              {/* Field 5: Link nhập hàng */}
              <div className="flex items-center justify-between gap-3">
                <label className="text-xs text-[#424245] shrink-0 w-32">Link nhập hàng</label>
                <input
                  type="text"
                  value={form.importUrl}
                  onChange={(e) => setForm({ ...form, importUrl: e.target.value })}
                  placeholder="Enter để thêm link sản phẩm"
                  className="flex-1 p-2 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                />
              </div>

              {/* Field 6: Thuộc tính sản phẩm */}
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#424245] font-normal">Thuộc tính sản phẩm</span>
                <button
                  type="button"
                  onClick={() => {
                    const attr = prompt("Nhập tên thuộc tính (VD: Màu sắc, Kích thước, Khối lượng):");
                    if (attr) alert(`Đã thêm thuộc tính: ${attr}`);
                  }}
                  className="h-9 px-3.5 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[13px] font-medium flex items-center space-x-1 cursor-pointer shadow-none"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm thuộc tính</span>
                </button>
              </div>

              {/* Field 7: SP tặng kèm */}
              <div className="flex items-center justify-between gap-3">
                <label className="text-xs text-[#424245] shrink-0 w-32">SP tặng kèm</label>
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={form.bonusProduct}
                    onChange={(e) => setForm({ ...form, bonusProduct: e.target.value })}
                    placeholder="Tìm sản phẩm"
                    className="w-full p-2 pr-8 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                  />
                  <Search className="w-3.5 h-3.5 text-[#86868B] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Box: MẪU MÃ (VARIANTS TABLE) */}
        <div className="bg-[#F5F5F7] rounded-[18px]/90 shadow-none p-4 space-y-3">
          {/* Variants Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center space-x-2 flex-wrap gap-y-2">
              <div className="relative w-48">
                <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={variantSearch}
                  onChange={(e) => setVariantSearch(e.target.value)}
                  placeholder="Tìm mẫu mã"
                  className="w-full pl-8 pr-2.5 py-1.5 border border-zinc-300 rounded-md text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setNotification("Đã đồng bộ mẫu mã sản phẩm");
                  setTimeout(() => setNotification(null), 2500);
                }}
                className="h-9 px-3.5 bg-white border border-[#D2D2D7] hover:bg-white rounded-full text-[13px] font-medium text-[#424245] flex items-center space-x-1 cursor-pointer"
              >
                <RotateCw className="w-3 h-3 text-[#6E6E73]" />
                <span>Đồng bộ</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (selectedVariantIds.length === 0) {
                    setNotification("Chọn ít nhất 1 mẫu mã (ô tick đầu dòng) để chuyển kho");
                    setTimeout(() => setNotification(null), 2500);
                    return;
                  }
                  setIsTransferModalOpen(true);
                }}
                className="h-9 px-3.5 bg-white border border-[#D2D2D7] hover:bg-white rounded-full text-[13px] font-medium text-[#424245] flex items-center space-x-1 cursor-pointer"
              >
                <ArrowLeftRight className="w-3 h-3 text-[#6E6E73]" />
                <span>
                  Chuyển kho{selectedVariantIds.length > 0 ? ` (${selectedVariantIds.length})` : ""}
                </span>
              </button>

              <label className="flex items-center space-x-1.5 text-xs text-[#424245] cursor-pointer select-none ml-2">
                <input
                  type="checkbox"
                  checked={autoGenSku}
                  onChange={(e) => setAutoGenSku(e.target.checked)}
                  className="w-4 h-4 rounded text-[#424245] border-zinc-300 cursor-pointer"
                />
                <span>Tự động tạo mã mẫu</span>
              </label>
            </div>

            <div>
              <button
                type="button"
                onClick={handleAddNewVariantRow}
                className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[13px] font-medium flex items-center space-x-1 cursor-pointer shadow-none"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm mẫu mã</span>
              </button>
            </div>
          </div>

          {/* Variants Table */}
          <div className="overflow-x-auto border border-[#D2D2D7] rounded-md">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-[#f0f4f9] text-[#424245] font-medium border-b border-[#D2D2D7]">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={
                        displayedVariants.length > 0 &&
                        displayedVariants.every((v) => selectedVariantIds.includes(v.id))
                      }
                      onChange={() => {
                        const ids = displayedVariants.map((v) => v.id);
                        setSelectedVariantIds((prev) =>
                          ids.every((id) => prev.includes(id))
                            ? prev.filter((id) => !ids.includes(id))
                            : [...new Set([...prev, ...ids])]
                        );
                      }}
                      title="Chọn tất cả mẫu mã"
                      className="w-3.5 h-3.5 rounded border-zinc-300 cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3 w-10 text-center"></th>
                  <th className="py-2.5 px-3">Hình ảnh</th>
                  <th className="py-2.5 px-3">Mã mẫu</th>
                  <th className="py-2.5 px-3">Mã vạch</th>
                  <th className="py-2.5 px-3 text-right">Giá nhập cuối</th>
                  <th className="py-2.5 px-3 text-right">Giá bán</th>
                  <th className="py-2.5 px-3">Thuộc tính</th>
                  <th className="py-2.5 px-3 text-right">Trọng lượng (g)</th>
                  <th className="py-2.5 px-3 text-right">Tổng nhập</th>
                  <th className="py-2.5 px-3 text-right">Có thể bán</th>
                  <th className="py-2.5 px-3 text-right">Tồn kho</th>
                  <th className="py-2.5 px-3 text-right">Sắp về</th>
                  <th className="py-2.5 px-3 text-right">Đang hoàn</th>
                  <th className="py-2.5 px-3 text-center">D x R x C</th>
                  <th className="py-2.5 px-3 w-10 text-center"></th>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <Settings className="w-3.5 h-3.5 text-[#424245] mx-auto" />
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                {displayedVariants.map((v) => {
                  return (
                    <tr key={v.id} className="hover:bg-[#F5F5F7]/70 transition-colors">
                      {/* 0. Chọn để chuyển kho */}
                      <td className="py-2 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedVariantIds.includes(v.id)}
                          onChange={() => {
                            setSelectedVariantIds((prev) =>
                              prev.includes(v.id)
                                ? prev.filter((id) => id !== v.id)
                                : [...prev, v.id]
                            );
                          }}
                          title="Chọn mẫu mã để chuyển kho"
                          className="w-3.5 h-3.5 rounded border-zinc-300 cursor-pointer"
                        />
                      </td>

                      {/* 1. Toggle */}
                      <td className="py-2 px-3 text-center">
                        <div
                          onClick={() => {
                            updateVariantById(v.id, {
                              active: v.active === undefined ? false : !v.active,
                            });
                          }}
                          className={`w-7 h-4 flex items-center rounded-full p-0.5 cursor-pointer mx-auto transition-colors ${
                            v.active !== false ? "bg-[#0071E3] justify-end" : "bg-zinc-300 justify-start"
                          }`}
                        >
                          <div className="w-3 h-3 rounded-full bg-white shadow-none" />
                        </div>
                      </td>

                      {/* 2. Hình ảnh */}
                      <td className="py-2 px-3">
                        <div className="w-7 h-7 rounded border border-[#D2D2D7] bg-[#F5F5F7] flex items-center justify-center text-[#86868B] hover:text-[#515154] cursor-pointer">
                          <ImageIcon className="w-3.5 h-3.5" />
                        </div>
                      </td>

                      {/* 3. Mã mẫu */}
                      <td className="py-2 px-3 font-medium text-[#1D1D1F]">
                        <input
                          type="text"
                          value={v.sku}
                          onChange={(e) => {
                            updateVariantById(v.id, {
                              sku: e.target.value.toUpperCase(),
                              name: e.target.value.toUpperCase(),
                            });
                          }}
                          className="w-16 p-1 border border-transparent hover:border-zinc-300 focus:border-blue-500 rounded text-xs font-medium text-[#1D1D1F] bg-transparent focus:bg-white"
                        />
                      </td>

                      {/* 4. Mã vạch */}
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={v.barcode || ""}
                          onChange={(e) => {
                            updateVariantById(v.id, { barcode: e.target.value });
                          }}
                          className="w-16 p-1 border border-transparent hover:border-zinc-300 focus:border-blue-500 rounded text-xs text-[#424245] bg-transparent focus:bg-white"
                        />
                      </td>

                      {/* 5. Giá nhập cuối */}
                      <td className="py-2 px-3 text-right">
                        <input
                          type="text"
                          value={v.costPrice ? Number(v.costPrice).toLocaleString("vi-VN") + " đ" : ""}
                          placeholder="0 đ"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            const num = Number(e.target.value.replace(/\D/g, "")) || 0;
                            updateVariantById(v.id, { costPrice: num });
                          }}
                          className="w-24 p-1 border border-transparent hover:border-zinc-300 focus:border-blue-500 rounded text-xs text-right text-[#1D1D1F] bg-transparent focus:bg-white tabular-nums"
                        />
                      </td>

                      {/* 6. Giá bán */}
                      <td className="py-2 px-3 text-right">
                        <input
                          type="text"
                          value={v.price ? Number(v.price).toLocaleString("vi-VN") + " đ" : ""}
                          placeholder="0 đ"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            const num = Number(e.target.value.replace(/\D/g, "")) || 0;
                            updateVariantById(v.id, { price: num });
                          }}
                          className="w-24 p-1 border border-transparent hover:border-zinc-300 focus:border-blue-500 rounded text-xs text-right font-medium text-[#1D1D1F] bg-transparent focus:bg-white tabular-nums"
                        />
                      </td>

                      {/* 7. Thuộc tính */}
                      <td className="py-2 px-3 text-[#86868B]">
                        {v.attributes || "-"}
                      </td>

                      {/* 8. Trọng lượng (g) */}
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          value={v.weightGrams || 100}
                          onChange={(e) => {
                            updateVariantById(v.id, {
                              weightGrams: Number(e.target.value) || 0,
                            });
                          }}
                          className="w-16 p-1 border border-transparent hover:border-zinc-300 focus:border-blue-500 rounded text-xs text-right text-[#1D1D1F] bg-transparent focus:bg-white tabular-nums"
                        />
                      </td>

                      {/* 9. Tổng nhập */}
                      <td className="py-2 px-3 text-right tabular-nums text-[#424245]">
                        {Number(v.totalImport || 1000).toLocaleString("vi-VN")}
                      </td>

                      {/* 10. Có thể bán */}
                      <td className="py-2 px-3 text-right tabular-nums text-[#1D1D1F]">
                        <span className="inline-flex items-center space-x-1">
                          <span>{Number(v.availableStock ?? v.stock ?? 0).toLocaleString("vi-VN")}</span>
                          <Pencil
                            onClick={() => {
                              const val = prompt("Nhập số lượng có thể bán:", String(v.availableStock ?? v.stock ?? 0));
                              if (val !== null) {
                                const num = Number(val) || 0;
                                const whEntries = Object.entries(v.stockByWarehouse || {});
                                updateVariantById(v.id, {
                                  availableStock: num,
                                  stock: num,
                                  // Chi 1 kho thi dong bo luon ton theo kho,
                                  // khong de stockByWarehouse cu ghi de khi luu.
                                  ...(whEntries.length === 1
                                    ? { stockByWarehouse: { [whEntries[0][0]]: num } }
                                    : {}),
                                });
                              }
                            }}
                            className="w-3 h-3 text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
                          />
                        </span>
                      </td>

                      {/* 11. Tồn kho */}
                      <td className="py-2 px-3 text-right tabular-nums text-[#424245]">
                        <div>{Number(v.stock || 0).toLocaleString("vi-VN")}</div>
                        {v.stockByWarehouse && Object.keys(v.stockByWarehouse).length > 0 && (
                          <div className="text-[10px] text-[#86868B] font-normal whitespace-normal max-w-[180px] ml-auto">
                            {Object.entries(v.stockByWarehouse)
                              .map(
                                ([wid, q]) =>
                                  `${warehouses.find((w) => w.id === wid)?.name || wid}: ${Number(q).toLocaleString("vi-VN")}`
                              )
                              .join(" · ")}
                          </div>
                        )}
                      </td>

                      {/* 12. Sắp về */}
                      <td className="py-2 px-3 text-right tabular-nums text-[#6E6E73]">
                        {v.incomingStock || 0}
                      </td>

                      {/* 13. Đang hoàn */}
                      <td className="py-2 px-3 text-right tabular-nums text-[#6E6E73]">
                        {v.returningStock || 0}
                      </td>

                      {/* 14. D x R x C */}
                      <td className="py-2 px-3 text-center text-[#6E6E73]">
                        {v.dimensions || "0 x 0 x 0"}
                      </td>

                      {/* 15. Xóa */}
                      <td className="py-2 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setForm({
                              ...form,
                              variants: form.variants.filter((item) => item.id !== v.id),
                            });
                          }}
                          className="text-rose-500 hover:text-rose-700 cursor-pointer p-1"
                          title="Xóa mẫu mã"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>

                      {/* 16. Setting empty cell */}
                      <td className="py-2 px-3"></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal chuyển kho thật giữa 2 kho */}
        {isTransferModalOpen && (
          <TransferStockModal
            productName={form.name || "Sản phẩm"}
            sourceWarehouse={
              warehouses.find((w) => form.warehouseIds.includes(w.name)) ||
              warehouses[0] || {
                id: "",
                name: form.warehouseIds[0] || "Kho gia vị 1",
              }
            }
            warehouses={warehouses}
            variants={form.variants.filter((v) => selectedVariantIds.includes(v.id))}
            onClose={() => setIsTransferModalOpen(false)}
            onConfirm={handleTransferStock}
          />
        )}
      </div>
    );
  }// ==========================================
  // ==========================================
  // VIEW MODE: PRODUCT LIST DATA GRID
  // ==========================================
  return (
    <div className="min-h-[calc(100vh-56px)] bg-white p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner Alert */}
      {notification && (
        <div className="p-3 bg-emerald-600 text-white rounded-[18px] text-xs font-medium flex items-center space-x-2 animate-in fade-in shadow-none">
          <Check className="w-4 h-4" />
          <span>{notification}</span>
        </div>
      )}

      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[17px] font-medium tracking-tight text-[#1D1D1F] flex items-center space-x-2">
            <Boxes className="w-5 h-5 text-[#1D1D1F]" />
            <span>Danh Sách Sản Phẩm & Quản Lý Kho</span>
          </h1>
          <p className="text-[13px] text-[#6E6E73] mt-1">
            Quản lý tồn kho thực tế, giá vốn, giá bán và xuất nhập kho chính xác
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          {activeTab === "PRODUCTS" ? (
            <button
              onClick={handleOpenCreate}
              className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-none"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm sản phẩm</span>
            </button>
          ) : (
            <button
              onClick={openCreateWarehouse}
              className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-none"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm kho hàng</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center space-x-1 border-b border-[#D2D2D7] text-xs">
        <button
          onClick={() => setActiveTab("PRODUCTS")}
          className={`py-2.5 px-4 border-b-2 font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer flex items-center space-x-2 ${
            activeTab === "PRODUCTS"
              ? "border-[#1D1D1F] text-[#1D1D1F]"
              : "border-transparent text-[#6E6E73] hover:text-[#1D1D1F]"
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Sản phẩm ({products.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("WAREHOUSES")}
          className={`py-2.5 px-4 border-b-2 font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer flex items-center space-x-2 ${
            activeTab === "WAREHOUSES"
              ? "border-[#1D1D1F] text-[#1D1D1F]"
              : "border-transparent text-[#6E6E73] hover:text-[#1D1D1F]"
          }`}
        >
          <Boxes className="w-4 h-4" />
          <span>Hệ thống kho hàng ({warehouses.length})</span>
        </button>
      </div>

      {/* TAB 1: PRODUCT LIST DATA GRID */}
      {activeTab === "PRODUCTS" && (
        <div className="bg-[#F5F5F7] rounded-[18px]/80 shadow-none overflow-hidden flex flex-col">
          {/* Sub Filters & Search */}
          <div className="p-3.5 border-b border-[#D2D2D7]/80 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white">
            <div className="flex items-center space-x-2 flex-1 max-w-md">
              <div className="relative w-full">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#86868B]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm sản phẩm theo tên, SKU, barcode..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F5F5F7] focus:bg-white border border-[#D2D2D7] rounded-lg text-[#1D1D1F] outline-hidden focus:border-zinc-400 transition-colors"
                />
              </div>
            </div>

            {/* Quick Status Chips */}
            <div className="flex items-center space-x-1.5 text-xs">
              <button
                onClick={() => setFilterStockStatus("ALL")}
                className={`h-8 px-3 rounded-full text-xs font-medium cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] tabular-nums border ${
                  filterStockStatus === "ALL"
                    ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                    : "text-[#515154] hover:bg-[#F5F5F7]"
                }`}
              >
                Tất cả ({products.length})
              </button>
              <button
                onClick={() => setFilterStockStatus("LOW_STOCK")}
                className={`h-8 px-3 rounded-full text-xs font-medium cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] border ${
                  filterStockStatus === "LOW_STOCK"
                    ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                    : "text-[#515154] hover:bg-[#F5F5F7]"
                }`}
              >
                Sắp hết hàng
              </button>
              <button
                onClick={() => setFilterStockStatus("OUT_OF_STOCK")}
                className={`h-8 px-3 rounded-full text-xs font-medium cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] border ${
                  filterStockStatus === "OUT_OF_STOCK"
                    ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                    : "text-[#515154] hover:bg-[#F5F5F7]"
                }`}
              >
                Hết hàng
              </button>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-16 text-center text-xs text-[#6E6E73] space-y-3">
              <div className="w-12 h-12 rounded-[18px] bg-[#F5F5F7] flex items-center justify-center mx-auto text-[#6E6E73]">
                <Package className="w-6 h-6" />
              </div>
              <p className="font-medium text-[#1D1D1F] text-[13px]">Chưa có sản phẩm nào trong kho</p>
              <p className="text-xs text-[#6E6E73] max-w-sm mx-auto">
                Bấm vào nút bên dưới để tạo sản phẩm đầu tiên với đầy đủ giá bán, giá vốn và phân loại phiên bản.
              </p>
              <button
                onClick={handleOpenCreate}
                className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium cursor-pointer inline-flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shadow-none"
              >
                <Plus className="w-4 h-4" />
                <span>+ Thêm sản phẩm mới</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F5F7]/80 text-xs uppercase tracking-wide text-[#6E6E73] font-medium border-b border-[#D2D2D7]">
                  <tr>
                    <th className="py-3 px-4 w-10">
                      <input
                        type="checkbox"
                        checked={
                          selectedProductIds.length > 0 &&
                          selectedProductIds.length === filteredProducts.length
                        }
                        onChange={(e) =>
                          setSelectedProductIds(
                            e.target.checked ? filteredProducts.map((p) => p.id) : []
                          )
                        }
                        className="rounded border-zinc-300 text-[#424245] focus:ring-blue-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Sản phẩm</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Mã SKU / Barcode</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Danh mục</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Giá bán</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Giá vốn</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-center">Tồn vật lý</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-center">Có thể bán</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-center">Đang giao</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Kho hàng</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {filteredProducts.map((p) => {
                    const isChecked = selectedProductIds.includes(p.id);
                    return (
                      <tr key={p.id} className="hover:bg-[#F5F5F7]/60 transition-colors">
                        <td className="py-2.5 px-4">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              setSelectedProductIds((prev) =>
                                prev.includes(p.id) ? prev.filter((i) => i !== p.id) : [...prev, p.id]
                              )
                            }
                            className="rounded border-zinc-300 text-[#424245] focus:ring-blue-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-4 font-medium text-[#1D1D1F]">
                          <div className="flex items-center space-x-3">
                            {p.image ? (
                              <img
                                src={p.image}
                                alt={p.name}
                                className="w-9 h-9 rounded-lg object-cover border border-[#D2D2D7] shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-[#F5F5F7] text-[#86868B] flex items-center justify-center shrink-0">
                                <Package className="w-4 h-4" />
                              </div>
                            )}
                            <div>
                              <p className="truncate max-w-xs">{p.name}</p>
                              {p.variants && p.variants.length > 0 && (
                                <span className="text-[11px] text-[#86868B] whitespace-nowrap">
                                  {p.variants.length} phiên bản
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[#1D1D1F] tabular-nums">
                          <div>{p.sku}</div>
                          {p.barcode && <div className="text-xs text-[#86868B]">{p.barcode}</div>}
                        </td>
                        <td className="py-2.5 px-4 text-[#515154]">{p.category || "Gia vị sấy lạnh"}</td>
                        <td className="py-2.5 px-4 text-right font-medium text-[#1D1D1F] tabular-nums">
                          {p.basePrice.toLocaleString("vi-VN")}₫
                        </td>
                        <td className="py-2.5 px-4 text-right text-[#6E6E73] tabular-nums">
                          {(p.costPrice || 0).toLocaleString("vi-VN")}₫
                        </td>
                        <td className="py-2.5 px-4 text-center font-medium text-[#1D1D1F] tabular-nums">
                          {p.physicalStock} {p.unit}
                        </td>
                        <td className="py-2.5 px-4 text-center tabular-nums">
                          <span className="flex items-center justify-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${
                              p.availableStock <= 0
                                ? "bg-rose-500"
                                : p.availableStock <= (p.minStockAlert || 5)
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                            }`} />
                            {p.availableStock}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-center text-[#6E6E73] tabular-nums">
                          {p.shippingStock || 0}
                        </td>
                        <td className="py-2.5 px-4 text-[#1D1D1F]">
                          {p.warehouseName || "Kho Tổng"}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="flex items-center justify-end space-x-1.5">
                            <button
                              onClick={() => handleOpenEdit(p)}
                              className="w-9 h-9 flex items-center justify-center text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7] active:scale-[0.98] rounded-full transition-colors cursor-pointer"
                              title="Chỉnh sửa sản phẩm"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={async () => {
                                if (confirm(`Bạn có chắc muốn xóa sản phẩm "${p.name}"?`)) {
                                  const r = await deleteProduct(p.id);
                                  if (typeof r === "string") alert(r);
                                }
                              }}
                              className="w-9 h-9 flex items-center justify-center text-[#6E6E73] hover:text-rose-600 hover:bg-rose-50 active:scale-[0.98] rounded-full transition-colors cursor-pointer"
                              title="Xóa sản phẩm"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: WAREHOUSE SYSTEM */}
      {activeTab === "WAREHOUSES" && (
        <div className="bg-[#F5F5F7] rounded-[18px]/80 shadow-none overflow-hidden">
          {warehouses.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#6E6E73] space-y-2">
              <p className="font-medium text-[#1D1D1F] text-[13px]">Chưa có kho hàng nào</p>
              <p className="text-xs text-[#86868B]">
                Tạo kho hàng để gán sản phẩm và xuất đơn hàng chính xác.
              </p>
              <button
                onClick={openCreateWarehouse}
                className="mt-3 h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shadow-none"
              >
                + Thêm kho hàng đầu tiên
              </button>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-white border-b border-[#D2D2D7] text-xs uppercase tracking-wide text-[#6E6E73] font-medium">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">Tên kho</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Mã kho</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Địa chỉ kho</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Số điện thoại</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Loại kho</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4e6eb]">
                {warehouses.map((w) => (
                  <tr key={w.id} className="hover:bg-[#f0f2f5]/50">
                    <td className="py-3 px-4 font-medium text-[#050505] whitespace-nowrap">{w.name}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#65676b] whitespace-nowrap">{w.code}</td>
                    <td className="py-3 px-4 text-[#050505] truncate max-w-[260px]" title={[w.address, w.ward, w.district, w.province].filter(Boolean).join(", ")}>{[w.address, w.ward, w.district, w.province].filter(Boolean).join(", ") || "(Chưa có)"}</td>
                    <td className="py-3 px-4 text-[#050505] whitespace-nowrap">{w.phone || "(Chưa có)"}</td>
                    <td className="py-3 px-4">
                      {w.isDefault ? (
                        <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          Kho mặc định
                        </span>
                      ) : (
                        <span className="text-[#515154] whitespace-nowrap">Kho phụ</span>
                      )}
                      <span className="block text-[11px] text-[#86868B]">{w.isActive === false ? "Ngừng hoạt động" : "Đang hoạt động"}</span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => openEditWarehouse(w)}
                        className="h-9 px-3 inline-flex items-center gap-1.5 text-[#424245] hover:text-[#1D1D1F] hover:bg-white rounded-full cursor-pointer font-medium"
                        title="Sửa thông tin kho"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Sửa
                      </button>
                      <button
                        onClick={async () => {
                          if (!confirm(`Bạn có chắc muốn xóa kho "${w.name}"?`)) return;
                          const result = await deleteWarehouse(w.id);
                          if (!result.ok) alert(result.error || "Không xóa được kho hàng");
                          else if (result.newDefault) setNotification(`Đã xóa kho. Kho mặc định mới: ${result.newDefault.name} — ${result.newDefault.code}`);
                        }}
                        className="w-9 h-9 inline-flex items-center justify-center text-[#65676b] hover:text-rose-600 hover:bg-rose-50 rounded-full cursor-pointer align-middle"
                        title="Xóa kho"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Modal: Thêm kho hàng */}
      {isWarehouseModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in">
          <div className="bg-white rounded-[18px] border border-[#e4e6eb] max-w-md w-full p-5 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-[#e4e6eb] pb-2.5">
              <h3 className="text-[13px] font-medium text-[#050505]">{editingWarehouseId ? "Sửa thông tin kho hàng" : "Thêm kho hàng mới"}</h3>
              <button
                onClick={() => setIsWarehouseModalOpen(false)}
                className="text-[#65676b] hover:text-[#050505] cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveWarehouse} className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-[#050505] block mb-1">Tên kho *</label>
                <input
                  type="text"
                  required
                  value={whForm.name}
                  onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                  placeholder="VD: Kho Gia Vị Kinh Môn..."
                  className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-[#050505] block mb-1">Mã kho</label>
                  <input
                    type="text"
                    value={whForm.code}
                    onChange={(e) => setWhForm({ ...whForm, code: e.target.value })}
                    placeholder="VD: KHO-KM"
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]"
                  />
                </div>
                <div>
                  <label className="font-medium text-[#050505] block mb-1">Số điện thoại</label>
                  <input
                    type="text"
                    value={whForm.phone}
                    onChange={(e) => setWhForm({ ...whForm, phone: e.target.value })}
                    placeholder="09..."
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]"
                  />
                </div>
              </div>

              <div>
                <label className="font-medium text-[#050505] block mb-1">Địa chỉ kho</label>
                <input
                  type="text"
                  value={whForm.address}
                  onChange={(e) => setWhForm({ ...whForm, address: e.target.value })}
                  placeholder="Kinh Môn, Hải Dương..."
                  className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-medium text-[#050505] block mb-1">Tỉnh/Thành phố</label>
                  <input type="text" value={whForm.province} onChange={(e) => setWhForm({ ...whForm, province: e.target.value })} className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]" />
                </div>
                <div>
                  <label className="font-medium text-[#050505] block mb-1">Quận/Huyện</label>
                  <input type="text" value={whForm.district} onChange={(e) => setWhForm({ ...whForm, district: e.target.value })} className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]" />
                </div>
                <div>
                  <label className="font-medium text-[#050505] block mb-1">Phường/Xã</label>
                  <input type="text" value={whForm.ward} onChange={(e) => setWhForm({ ...whForm, ward: e.target.value })} className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]" />
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-[#6E6E73]">
                Địa chỉ kho này chỉ là thông tin kho xuất hàng. Địa chỉ kho/lấy hàng SPX sửa trong cấu hình SPX; địa chỉ in trên nhãn sửa riêng trong Cài đặt mẫu nhãn SPX.
              </p>

              <div className="flex items-center space-x-2 pt-1">
                <input
                  type="checkbox"
                  id="whDefaultCheck"
                  checked={whForm.isDefault}
                  onChange={(e) => setWhForm({ ...whForm, isDefault: e.target.checked })}
                  className="rounded text-[#0084ff]"
                />
                <label htmlFor="whDefaultCheck" className="text-[#050505] cursor-pointer font-medium">
                  Đặt làm kho xuất hàng mặc định
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <input type="checkbox" id="whActiveCheck" checked={whForm.isActive} onChange={(e) => setWhForm({ ...whForm, isActive: e.target.checked })} className="rounded text-[#0084ff]" />
                <label htmlFor="whActiveCheck" className="text-[#050505] cursor-pointer font-medium">Đang hoạt động</label>
              </div>
              {whError && <p className="text-rose-600 font-medium">{whError}</p>}

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-[#e4e6eb]">
                <button
                  type="button"
                  onClick={() => setIsWarehouseModalOpen(false)}
                  className="h-9 px-3.5 bg-white border border-[#D2D2D7] rounded-full text-[13px] font-medium text-[#424245] hover:bg-white cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={whSaving}
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[13px] font-medium cursor-pointer disabled:opacity-60"
                >
                  {whSaving ? "Đang lưu..." : editingWarehouseId ? "Lưu thay đổi" : "Lưu kho hàng"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
