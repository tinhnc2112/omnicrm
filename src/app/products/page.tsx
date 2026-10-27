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
  Sparkles,
  Download,
  Filter,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { Product, ProductVariant, Warehouse } from "@/types";

export default function ProductsPage() {
  const {
    products,
    warehouses,
    createProduct,
    deleteProduct,
    createWarehouse,
    deleteWarehouse,
    fetchProducts,
  } = useCrmStore();

  const [activeTab, setActiveTab] = useState<"PRODUCTS" | "WAREHOUSES">("PRODUCTS");
  const [filterStockStatus, setFilterStockStatus] = useState<"ALL" | "OUT_OF_STOCK" | "LOW_STOCK">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);

  // Mode: "LIST" (Bảng danh sách) hoặc "CREATE" (Màn hình Thêm sản phẩm chi tiết Poscake)
  const [viewMode, setViewMode] = useState<"LIST" | "CREATE">("LIST");
  const [editingProductId, setEditingProductId] = useState<string | null>(null);

  // Form State: Màn hình Thêm Sản Phẩm Mới (Y hệt ảnh 5 đáy cột giữa)
  const [form, setForm] = useState({
    name: "",
    sku: "",
    barcode: "",
    category: "Gia vị sấy lạnh",
    unit: "hộp",
    weightGrams: 100,
    basePrice: 0,
    costPrice: 0,
    warehouseId: "",
    initialStock: 0,
    minStockAlert: 5,
    allowNegativeStock: false,
    description: "",
    image: "",
    hasVariants: false,
    variants: [] as ProductVariant[],
  });

  // Variant helper state
  const [variantInputName, setVariantInputName] = useState("Khối lượng");
  const [variantInputValue, setVariantInputValue] = useState("");

  // Warehouse Modal State
  const [isWarehouseModalOpen, setIsWarehouseModalOpen] = useState(false);
  const [whForm, setWhForm] = useState({
    name: "",
    code: "",
    address: "",
    phone: "",
    isDefault: false,
  });

  const [notification, setNotification] = useState<string | null>(null);

  const resetForm = () => {
    setForm({
      name: "",
      sku: "",
      barcode: "",
      category: "Gia vị sấy lạnh",
      unit: "hộp",
      weightGrams: 100,
      basePrice: 0,
      costPrice: 0,
      warehouseId: warehouses[0]?.id || "",
      initialStock: 0,
      minStockAlert: 5,
      allowNegativeStock: false,
      description: "",
      image: "",
      hasVariants: false,
      variants: [],
    });
    setEditingProductId(null);
  };

  const handleOpenCreate = () => {
    resetForm();
    setViewMode("CREATE");
  };

  const handleOpenEdit = (p: Product) => {
    setEditingProductId(p.id);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || "",
      category: p.category || "Gia vị sấy lạnh",
      unit: p.unit || "hộp",
      weightGrams: p.weightGrams || 100,
      basePrice: p.basePrice || 0,
      costPrice: p.costPrice || 0,
      warehouseId: p.warehouseId || warehouses[0]?.id || "",
      initialStock: p.availableStock || 0,
      minStockAlert: p.minStockAlert || 5,
      allowNegativeStock: Boolean(p.allowNegativeStock),
      description: p.description || "",
      image: p.image || "",
      hasVariants: (p.variants && p.variants.length > 0) || false,
      variants: p.variants || [],
    });
    setViewMode("CREATE");
  };

  const handleAddVariant = () => {
    if (!variantInputValue.trim()) return;
    const variantName = variantInputValue.trim();
    const newVar: ProductVariant = {
      id: `var_${Date.now()}_${Math.random()}`,
      name: variantName,
      sku: `${form.sku || "SKU"}-${variantName.replace(/\s+/g, "").toUpperCase()}`,
      price: form.basePrice || 0,
      costPrice: form.costPrice || 0,
      weightGrams: form.weightGrams || 100,
      stock: form.initialStock || 0,
    };
    setForm({ ...form, variants: [...form.variants, newVar] });
    setVariantInputValue("");
  };

  const handleRemoveVariant = (id: string) => {
    setForm({ ...form, variants: form.variants.filter((v) => v.id !== id) });
  };

  const handleSaveProduct = async (continueCreating: boolean = false) => {
    if (!form.name.trim()) {
      alert("Vui lòng nhập Tên sản phẩm");
      return;
    }

    try {
      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim() || `SKU-${Date.now().toString().slice(-6)}`,
        barcode: form.barcode.trim(),
        category: form.category,
        basePrice: Number(form.basePrice) || 0,
        costPrice: Number(form.costPrice) || 0,
        unit: form.unit,
        stock: Number(form.initialStock) || 0,
        weightGrams: Number(form.weightGrams) || 100,
        image: form.image,
        variants: form.hasVariants ? form.variants : [],
        warehouseId: form.warehouseId || warehouses[0]?.id,
        minStockAlert: Number(form.minStockAlert) || 5,
        allowNegativeStock: form.allowNegativeStock,
        description: form.description,
      };

      if (editingProductId) {
        await fetch("/api/products", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingProductId, ...payload }),
        });
        setNotification(`Đã cập nhật sản phẩm "${form.name}"`);
      } else {
        await createProduct(payload);
        setNotification(`Đã tạo thành công sản phẩm "${form.name}"`);
      }

      await fetchProducts();
      setTimeout(() => setNotification(null), 3500);

      if (continueCreating) {
        resetForm();
      } else {
        setViewMode("LIST");
        resetForm();
      }
    } catch (e: any) {
      alert("Lỗi khi lưu sản phẩm: " + e.message);
    }
  };

  const handleSaveWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whForm.name.trim()) return;

    await createWarehouse({
      name: whForm.name,
      code: whForm.code,
      address: whForm.address,
      phone: whForm.phone,
      isDefault: whForm.isDefault,
    });

    setWhForm({ name: "", code: "", address: "", phone: "", isDefault: false });
    setIsWarehouseModalOpen(false);
    setNotification("Đã thêm kho hàng mới thành công!");
    setTimeout(() => setNotification(null), 3000);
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

  const profitMargin =
    form.basePrice > 0 && form.costPrice > 0
      ? (((form.basePrice - form.costPrice) / form.basePrice) * 100).toFixed(1)
      : "0";

  // ==========================================
  // VIEW MODE: CREATE / EDIT PRODUCT (ẢNH 5 ĐÁY CỘT GIỮA)
  // ==========================================
  if (viewMode === "CREATE") {
    return (
      <div className="min-h-[calc(100vh-48px)] bg-[#f0f2f5] p-5 space-y-4">
        {/* Top Header Bar */}
        <div className="flex items-center justify-between bg-white px-5 py-3 rounded-xl border border-[#e4e6eb] shadow-2xs">
          <div className="flex items-center space-x-3">
            <button
              onClick={() => setViewMode("LIST")}
              className="p-1.5 hover:bg-[#f0f2f5] rounded-full text-[#65676b] hover:text-[#050505] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-sm font-bold text-[#050505]">
                {editingProductId ? "Chỉnh sửa sản phẩm" : "Thêm sản phẩm mới"}
              </h1>
              <p className="text-[11px] text-[#65676b]">
                Poscake Inventory • Cập nhật thông tin, phiên bản và quản lý tồn kho
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setViewMode("LIST")}
              className="px-3.5 py-1.5 text-xs font-semibold text-[#65676b] hover:bg-[#f0f2f5] rounded-lg border border-[#ced0d4] transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              onClick={() => handleSaveProduct(true)}
              className="px-3.5 py-1.5 text-xs font-semibold text-[#0084ff] hover:bg-[#e7f3ff] rounded-lg border border-[#0084ff] transition-colors cursor-pointer"
            >
              Lưu & Thêm tiếp
            </button>
            <button
              onClick={() => handleSaveProduct(false)}
              className="px-5 py-1.5 text-xs font-bold text-white bg-[#0084ff] hover:bg-[#0073e6] rounded-lg transition-colors cursor-pointer shadow-xs"
            >
              Lưu sản phẩm
            </button>
          </div>
        </div>

        {/* Form Body: 2 Columns Layout (Chuẩn Ảnh 5) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* CỘT TRÁI (7 cols): THÔNG TIN CHUNG, ẢNH, BIẾN THỂ */}
          <div className="lg:col-span-8 space-y-4">
            {/* Card 1: Thông tin chung */}
            <div className="bg-white p-5 rounded-xl border border-[#e4e6eb] shadow-2xs space-y-4 text-xs">
              <h2 className="text-xs font-bold text-[#050505] border-b border-[#e4e6eb] pb-2">
                Thông tin sản phẩm
              </h2>

              <div>
                <label className="font-semibold text-[#050505] block mb-1">
                  Tên sản phẩm <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="VD: Bột hành sấy lạnh nguyên chất 100g..."
                  className="w-full p-2.5 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs font-medium text-[#050505] outline-hidden focus:border-[#0084ff]"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-[#050505] block mb-1">Mã sản phẩm (SKU)</label>
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                    placeholder="VD: BH-100G"
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs font-mono font-medium text-[#050505] outline-hidden focus:border-[#0084ff]"
                  />
                </div>

                <div>
                  <label className="font-semibold text-[#050505] block mb-1">Mã vạch (Barcode)</label>
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    placeholder="VD: 893601234567"
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs font-mono text-[#050505] outline-hidden focus:border-[#0084ff]"
                  />
                </div>

                <div>
                  <label className="font-semibold text-[#050505] block mb-1">Đơn vị tính</label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    placeholder="hộp, gói, chai, cái..."
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs text-[#050505] outline-hidden focus:border-[#0084ff]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#050505] block mb-1">
                    Khối lượng vận chuyển (gram)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.weightGrams}
                    onChange={(e) => setForm({ ...form, weightGrams: Number(e.target.value) })}
                    placeholder="100"
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs text-[#050505] outline-hidden focus:border-[#0084ff]"
                  />
                  <span className="text-[10px] text-[#65676b]">Dùng để tính phí giao hàng GHN/GHTK tự động</span>
                </div>

                <div>
                  <label className="font-semibold text-[#050505] block mb-1">Danh mục sản phẩm</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full p-2 bg-white border border-[#ced0d4] rounded-lg text-xs font-medium text-[#050505] outline-hidden focus:border-[#0084ff]"
                  >
                    <option value="Gia vị sấy lạnh">Gia vị sấy lạnh (Bột hành, tỏi...)</option>
                    <option value="Nông sản Kinh Môn">Nông sản Kinh Môn</option>
                    <option value="Combo tiết kiệm">Combo tiết kiệm</option>
                    <option value="Hàng mẫu / Quà tặng">Hàng mẫu / Quà tặng</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-[#050505] block mb-1">Mô tả sản phẩm</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Mô tả thành phần, hạn sử dụng, hướng dẫn bảo quản..."
                  className="w-full p-2.5 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs text-[#050505] outline-hidden focus:border-[#0084ff]"
                />
              </div>
            </div>

            {/* Card 2: Hình ảnh sản phẩm */}
            <div className="bg-white p-5 rounded-xl border border-[#e4e6eb] shadow-2xs space-y-3 text-xs">
              <h2 className="text-xs font-bold text-[#050505] border-b border-[#e4e6eb] pb-2">
                Ảnh sản phẩm
              </h2>

              <div className="flex items-center space-x-4">
                {form.image ? (
                  <div className="relative group w-24 h-24 rounded-lg overflow-hidden border border-[#ced0d4]">
                    <img src={form.image} alt="Preview" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, image: "" })}
                      className="absolute top-1 right-1 p-1 bg-black/60 hover:bg-black text-white rounded-full text-[10px]"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <div className="w-24 h-24 rounded-lg border-2 border-dashed border-[#ced0d4] flex flex-col items-center justify-center text-[#65676b] bg-[#f0f2f5]">
                    <Upload className="w-5 h-5 mb-1" />
                    <span className="text-[10px]">Chưa có ảnh</span>
                  </div>
                )}

                <div className="flex-1 space-y-1">
                  <label className="font-semibold text-[#050505] block">Đường dẫn ảnh trực tiếp (URL)</label>
                  <input
                    type="text"
                    value={form.image}
                    onChange={(e) => setForm({ ...form, image: e.target.value })}
                    placeholder="https://example.com/anh-san-pham.jpg"
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs text-[#050505] outline-hidden focus:border-[#0084ff]"
                  />
                  <span className="text-[10px] text-[#65676b]">
                    Ảnh sẽ hiển thị trên danh sách sản phẩm và phiếu gửi hàng
                  </span>
                </div>
              </div>
            </div>

            {/* Card 3: Thuộc tính & Biến thể (Variants - Chuẩn Poscake) */}
            <div className="bg-white p-5 rounded-xl border border-[#e4e6eb] shadow-2xs space-y-3.5 text-xs">
              <div className="flex items-center justify-between border-b border-[#e4e6eb] pb-2">
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    id="hasVariantsCheckbox"
                    checked={form.hasVariants}
                    onChange={(e) => setForm({ ...form, hasVariants: e.target.checked })}
                    className="w-4 h-4 rounded text-[#0084ff] cursor-pointer"
                  />
                  <label htmlFor="hasVariantsCheckbox" className="font-bold text-[#050505] cursor-pointer">
                    Sản phẩm có nhiều phiên bản (Ví dụ: Khối lượng 100g, 200g, Hương vị...)
                  </label>
                </div>
              </div>

              {form.hasVariants && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center space-x-2">
                    <input
                      type="text"
                      value={variantInputValue}
                      onChange={(e) => setVariantInputValue(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddVariant())}
                      placeholder="Nhập tên phiên bản (VD: Hộp 100g, Hộp 200g, Hũ 500g)..."
                      className="flex-1 p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs text-[#050505] outline-hidden focus:border-[#0084ff]"
                    />
                    <button
                      type="button"
                      onClick={handleAddVariant}
                      className="px-3.5 py-2 bg-[#0084ff] hover:bg-[#0073e6] text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      + Thêm phiên bản
                    </button>
                  </div>

                  {form.variants.length > 0 && (
                    <div className="border border-[#e4e6eb] rounded-lg overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#f0f2f5] text-[#65676b] font-semibold border-b border-[#e4e6eb]">
                          <tr>
                            <th className="py-2 px-3">Tên phiên bản</th>
                            <th className="py-2 px-3">Mã SKU riêng</th>
                            <th className="py-2 px-3">Giá bán (₫)</th>
                            <th className="py-2 px-3">Giá vốn (₫)</th>
                            <th className="py-2 px-3">Tồn kho</th>
                            <th className="py-2 px-3 text-right">Xóa</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#f0f2f5]">
                          {form.variants.map((v, idx) => (
                            <tr key={v.id} className="hover:bg-[#fbfbfb]">
                              <td className="py-2 px-3 font-semibold text-[#050505]">{v.name}</td>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  value={v.sku}
                                  onChange={(e) => {
                                    const updated = [...form.variants];
                                    updated[idx].sku = e.target.value;
                                    setForm({ ...form, variants: updated });
                                  }}
                                  className="w-24 p-1 border border-[#ced0d4] rounded text-xs font-mono bg-white"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  value={v.price}
                                  onChange={(e) => {
                                    const updated = [...form.variants];
                                    updated[idx].price = Number(e.target.value) || 0;
                                    setForm({ ...form, variants: updated });
                                  }}
                                  className="w-24 p-1 border border-[#ced0d4] rounded text-xs text-right bg-white"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  value={v.costPrice || 0}
                                  onChange={(e) => {
                                    const updated = [...form.variants];
                                    updated[idx].costPrice = Number(e.target.value) || 0;
                                    setForm({ ...form, variants: updated });
                                  }}
                                  className="w-20 p-1 border border-[#ced0d4] rounded text-xs text-right bg-white"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  value={v.stock}
                                  onChange={(e) => {
                                    const updated = [...form.variants];
                                    updated[idx].stock = Number(e.target.value) || 0;
                                    setForm({ ...form, variants: updated });
                                  }}
                                  className="w-16 p-1 border border-[#ced0d4] rounded text-xs text-right bg-white"
                                />
                              </td>
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveVariant(v.id)}
                                  className="text-[#65676b] hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* CỘT PHẢI (4 cols): GIÁ CẢ, TỒN KHO, KHO HÀNG */}
          <div className="lg:col-span-4 space-y-4">
            {/* Card 1: Giá sản phẩm */}
            <div className="bg-white p-5 rounded-xl border border-[#e4e6eb] shadow-2xs space-y-3.5 text-xs">
              <h2 className="text-xs font-bold text-[#050505] border-b border-[#e4e6eb] pb-2">
                Giá bán & Giá vốn
              </h2>

              <div>
                <label className="font-semibold text-[#050505] block mb-1">
                  Giá bán lẻ (VNĐ) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.basePrice || ""}
                  onChange={(e) => setForm({ ...form, basePrice: Number(e.target.value) })}
                  placeholder="50000"
                  className="w-full p-2.5 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-sm font-bold text-[#050505] outline-hidden focus:border-[#0084ff]"
                />
              </div>

              <div>
                <label className="font-semibold text-[#050505] block mb-1">Giá vốn nhập hàng (VNĐ)</label>
                <input
                  type="number"
                  min={0}
                  value={form.costPrice || ""}
                  onChange={(e) => setForm({ ...form, costPrice: Number(e.target.value) })}
                  placeholder="30000"
                  className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs font-semibold text-[#050505] outline-hidden focus:border-[#0084ff]"
                />
              </div>

              <div className="p-3 bg-[#e7f3ff]/60 border border-[#0084ff]/20 rounded-lg flex items-center justify-between">
                <span className="text-[#65676b]">Tỷ suất lợi nhuận:</span>
                <span className="font-bold text-[#0084ff] text-sm">{profitMargin}%</span>
              </div>
            </div>

            {/* Card 2: Quản lý tồn kho & Kho hàng */}
            <div className="bg-white p-5 rounded-xl border border-[#e4e6eb] shadow-2xs space-y-3.5 text-xs">
              <h2 className="text-xs font-bold text-[#050505] border-b border-[#e4e6eb] pb-2">
                Kho hàng & Tồn kho
              </h2>

              <div>
                <label className="font-semibold text-[#050505] block mb-1">Kho xuất hàng</label>
                <select
                  value={form.warehouseId}
                  onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                  className="w-full p-2 bg-white border border-[#ced0d4] rounded-lg text-xs font-medium text-[#050505] outline-hidden focus:border-[#0084ff]"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} {w.isDefault ? "(Mặc định)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-[#050505] block mb-1">Tồn kho ban đầu</label>
                <input
                  type="number"
                  min={0}
                  value={form.initialStock || ""}
                  onChange={(e) => setForm({ ...form, initialStock: Number(e.target.value) })}
                  placeholder="100"
                  className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs font-semibold text-[#050505] outline-hidden focus:border-[#0084ff]"
                />
              </div>

              <div>
                <label className="font-semibold text-[#050505] block mb-1">Cảnh báo tồn tối thiểu</label>
                <input
                  type="number"
                  min={0}
                  value={form.minStockAlert}
                  onChange={(e) => setForm({ ...form, minStockAlert: Number(e.target.value) })}
                  className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs text-[#050505] outline-hidden focus:border-[#0084ff]"
                />
                <span className="text-[10px] text-[#65676b]">Hệ thống cảnh báo khi số lượng dưới mức này</span>
              </div>

              <div className="flex items-center space-x-2 pt-2 border-t border-[#e4e6eb]">
                <input
                  type="checkbox"
                  id="allowNegative"
                  checked={form.allowNegativeStock}
                  onChange={(e) => setForm({ ...form, allowNegativeStock: e.target.checked })}
                  className="w-4 h-4 rounded text-[#0084ff] cursor-pointer"
                />
                <label htmlFor="allowNegative" className="text-[#050505] cursor-pointer font-medium">
                  Cho phép bán khi hết hàng (Bán âm)
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // ==========================================
  // VIEW MODE: PRODUCT LIST DATA GRID
  // ==========================================
  return (
    <div className="min-h-[calc(100vh-56px)] bg-zinc-50/50 p-6 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner Alert */}
      {notification && (
        <div className="p-3 bg-emerald-600 text-white rounded-xl text-xs font-semibold flex items-center space-x-2 animate-in fade-in shadow-xs">
          <Check className="w-4 h-4" />
          <span>{notification}</span>
        </div>
      )}

      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight bg-linear-to-r from-zinc-950 to-zinc-600 bg-clip-text text-transparent text-balance flex items-center space-x-2">
            <Boxes className="w-5 h-5 text-zinc-900" />
            <span>Danh Sách Sản Phẩm & Quản Lý Kho</span>
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            Quản lý tồn kho thực tế, giá vốn, giá bán và xuất nhập kho chính xác
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          {activeTab === "PRODUCTS" ? (
            <button
              onClick={handleOpenCreate}
              className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>+ Thêm sản phẩm</span>
            </button>
          ) : (
            <button
              onClick={() => setIsWarehouseModalOpen(true)}
              className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>+ Thêm kho hàng</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center space-x-1 border-b border-zinc-200 text-xs">
        <button
          onClick={() => setActiveTab("PRODUCTS")}
          className={`py-2.5 px-4 border-b-2 font-semibold transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer flex items-center space-x-2 ${
            activeTab === "PRODUCTS"
              ? "border-zinc-900 text-zinc-900"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Sản phẩm ({products.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("WAREHOUSES")}
          className={`py-2.5 px-4 border-b-2 font-semibold transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer flex items-center space-x-2 ${
            activeTab === "WAREHOUSES"
              ? "border-zinc-900 text-zinc-900"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <Boxes className="w-4 h-4" />
          <span>Hệ thống kho hàng ({warehouses.length})</span>
        </button>
      </div>

      {/* TAB 1: PRODUCT LIST DATA GRID */}
      {activeTab === "PRODUCTS" && (
        <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden flex flex-col">
          {/* Sub Filters & Search */}
          <div className="p-3.5 border-b border-zinc-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white">
            <div className="flex items-center space-x-2 flex-1 max-w-md">
              <div className="relative w-full">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm sản phẩm theo tên, SKU, barcode..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-zinc-50 focus:bg-white border border-zinc-200 rounded-lg text-zinc-900 outline-hidden focus:border-zinc-400 transition-colors"
                />
              </div>
            </div>

            {/* Quick Status Chips */}
            <div className="flex items-center space-x-1.5 text-xs">
              <button
                onClick={() => setFilterStockStatus("ALL")}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] tabular-nums ${
                  filterStockStatus === "ALL"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                Tất cả ({products.length})
              </button>
              <button
                onClick={() => setFilterStockStatus("LOW_STOCK")}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  filterStockStatus === "LOW_STOCK"
                    ? "bg-amber-100 text-amber-900 font-semibold"
                    : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                Sắp hết hàng
              </button>
              <button
                onClick={() => setFilterStockStatus("OUT_OF_STOCK")}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  filterStockStatus === "OUT_OF_STOCK"
                    ? "bg-rose-100 text-rose-900 font-semibold"
                    : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                Hết hàng
              </button>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-16 text-center text-xs text-zinc-500 space-y-3">
              <div className="w-12 h-12 rounded-xl bg-zinc-100 flex items-center justify-center mx-auto text-zinc-500">
                <Package className="w-6 h-6" />
              </div>
              <p className="font-semibold text-zinc-900 text-sm">Chưa có sản phẩm nào trong kho</p>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                Bấm vào nút bên dưới để tạo sản phẩm đầu tiên với đầy đủ giá bán, giá vốn và phân loại phiên bản.
              </p>
              <button
                onClick={handleOpenCreate}
                className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>+ Thêm sản phẩm mới</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50/80 text-xs font-medium text-zinc-500 border-b border-zinc-200/80">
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
                        className="rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-4">Sản phẩm</th>
                    <th className="py-3 px-4">Mã SKU / Barcode</th>
                    <th className="py-3 px-4">Danh mục</th>
                    <th className="py-3 px-4 text-right">Giá bán</th>
                    <th className="py-3 px-4 text-right">Giá vốn</th>
                    <th className="py-3 px-4 text-center">Tồn vật lý</th>
                    <th className="py-3 px-4 text-center">Có thể bán</th>
                    <th className="py-3 px-4 text-center">Đang giao</th>
                    <th className="py-3 px-4">Kho hàng</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {filteredProducts.map((p) => {
                    const isChecked = selectedProductIds.includes(p.id);
                    return (
                      <tr key={p.id} className="hover:bg-zinc-50/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              setSelectedProductIds((prev) =>
                                prev.includes(p.id) ? prev.filter((i) => i !== p.id) : [...prev, p.id]
                              )
                            }
                            className="rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-zinc-900">
                          <div className="flex items-center space-x-3">
                            {p.image ? (
                              <img
                                src={p.image}
                                alt={p.name}
                                className="w-9 h-9 rounded-lg object-cover border border-zinc-200 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-zinc-100 text-zinc-700 font-bold text-xs flex items-center justify-center shrink-0">
                                🛍️
                              </div>
                            )}
                            <div>
                              <p className="truncate max-w-xs">{p.name}</p>
                              {p.variants && p.variants.length > 0 && (
                                <span className="text-xs text-blue-600 font-medium">
                                  {p.variants.length} phiên bản
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-zinc-800 tabular-nums">
                          <div>{p.sku}</div>
                          {p.barcode && <div className="text-xs text-zinc-400">{p.barcode}</div>}
                        </td>
                        <td className="py-3.5 px-4 text-zinc-600 font-medium">{p.category || "Gia vị sấy lạnh"}</td>
                        <td className="py-3.5 px-4 text-right font-semibold text-zinc-900 tabular-nums">
                          {p.basePrice.toLocaleString("vi-VN")}₫
                        </td>
                        <td className="py-3.5 px-4 text-right text-zinc-500 tabular-nums">
                          {(p.costPrice || 0).toLocaleString("vi-VN")}₫
                        </td>
                        <td className="py-3.5 px-4 text-center font-medium text-zinc-900 tabular-nums">
                          {p.physicalStock} {p.unit}
                        </td>
                        <td className="py-3.5 px-4 text-center tabular-nums">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-semibold text-xs ${
                              p.availableStock <= 0
                                ? "bg-rose-100 text-rose-800"
                                : p.availableStock <= (p.minStockAlert || 5)
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {p.availableStock}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center text-zinc-500 tabular-nums">
                          {p.shippingStock || 0}
                        </td>
                        <td className="py-3.5 px-4 text-zinc-800 font-medium">
                          {p.warehouseName || "Kho Tổng"}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end space-x-1.5">
                            <button
                              onClick={() => handleOpenEdit(p)}
                              className="p-1.5 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 active:scale-[0.98] rounded-lg transition-colors cursor-pointer"
                              title="Chỉnh sửa sản phẩm"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                if (confirm(`Bạn có chắc muốn xóa sản phẩm "${p.name}"?`)) {
                                  deleteProduct(p.id);
                                }
                              }}
                              className="p-1.5 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 active:scale-[0.98] rounded-lg transition-colors cursor-pointer"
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
        <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
          {warehouses.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-500 space-y-2">
              <p className="font-semibold text-zinc-900 text-sm">Chưa có kho hàng nào</p>
              <p className="text-xs text-zinc-400">
                Tạo kho hàng để gán sản phẩm và xuất đơn hàng chính xác.
              </p>
              <button
                onClick={() => setIsWarehouseModalOpen(true)}
                className="mt-3 px-4 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shadow-xs"
              >
                + Thêm kho hàng đầu tiên
              </button>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f0f2f5] border-b border-[#e4e6eb] text-[#65676b] font-bold uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Tên kho</th>
                  <th className="py-3 px-4">Mã kho</th>
                  <th className="py-3 px-4">Địa chỉ kho</th>
                  <th className="py-3 px-4">Số điện thoại</th>
                  <th className="py-3 px-4">Loại kho</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4e6eb]">
                {warehouses.map((w) => (
                  <tr key={w.id} className="hover:bg-[#f0f2f5]/50">
                    <td className="py-3 px-4 font-bold text-[#050505]">{w.name}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#65676b]">{w.code}</td>
                    <td className="py-3 px-4 text-[#050505]">{w.address || "(Chưa có)"}</td>
                    <td className="py-3 px-4 text-[#050505]">{w.phone || "(Chưa có)"}</td>
                    <td className="py-3 px-4">
                      {w.isDefault ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                          Kho mặc định
                        </span>
                      ) : (
                        <span className="text-[10px] text-[#65676b]">Kho phụ</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => {
                          if (confirm(`Bạn có chắc muốn xóa kho "${w.name}"?`)) {
                            deleteWarehouse(w.id);
                          }
                        }}
                        className="p-1.5 text-[#65676b] hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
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
          <div className="bg-white rounded-xl border border-[#e4e6eb] max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#e4e6eb] pb-2.5">
              <h3 className="text-sm font-bold text-[#050505]">Thêm kho hàng mới</h3>
              <button
                onClick={() => setIsWarehouseModalOpen(false)}
                className="text-[#65676b] hover:text-[#050505] cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveWarehouse} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-[#050505] block mb-1">Tên kho *</label>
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
                  <label className="font-semibold text-[#050505] block mb-1">Mã kho</label>
                  <input
                    type="text"
                    value={whForm.code}
                    onChange={(e) => setWhForm({ ...whForm, code: e.target.value })}
                    placeholder="VD: KHO-KM"
                    className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#050505] block mb-1">Số điện thoại</label>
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
                <label className="font-semibold text-[#050505] block mb-1">Địa chỉ kho</label>
                <input
                  type="text"
                  value={whForm.address}
                  onChange={(e) => setWhForm({ ...whForm, address: e.target.value })}
                  placeholder="Kinh Môn, Hải Dương..."
                  className="w-full p-2 bg-[#f0f2f5] focus:bg-white border border-[#ced0d4] rounded-lg text-xs outline-hidden focus:border-[#0084ff]"
                />
              </div>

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

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-[#e4e6eb]">
                <button
                  type="button"
                  onClick={() => setIsWarehouseModalOpen(false)}
                  className="px-3 py-1.5 border border-[#ced0d4] rounded-lg text-xs font-semibold text-[#65676b] hover:bg-[#f0f2f5] cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#0084ff] hover:bg-[#0073e6] text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  Lưu kho hàng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
