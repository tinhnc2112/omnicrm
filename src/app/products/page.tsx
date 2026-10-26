"use client";

import React, { useState } from "react";
import { Search, Plus, Trash2, X } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { Product, Warehouse } from "@/types";

export default function ProductsPage() {
  const {
    products,
    warehouses,
    createProduct,
    deleteProduct,
    createWarehouse,
    deleteWarehouse,
  } = useCrmStore();

  const [activeTab, setActiveTab] = useState<"PRODUCTS" | "WAREHOUSES">("PRODUCTS");
  const [searchQuery, setSearchQuery] = useState("");

  // Product Modal State
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [prodForm, setProdForm] = useState({
    name: "",
    sku: "",
    price: 0,
    stock: 0,
    unit: "cái",
  });

  // Warehouse Modal State
  const [isWarehouseModalOpen, setIsWarehouseModalOpen] = useState(false);
  const [whForm, setWhForm] = useState({
    name: "",
    code: "",
    address: "",
    phone: "",
    isDefault: false,
  });

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodForm.name.trim()) return;

    await createProduct({
      name: prodForm.name,
      sku: prodForm.sku,
      basePrice: Number(prodForm.price) || 0,
      availableStock: Number(prodForm.stock) || 0,
      physicalStock: Number(prodForm.stock) || 0,
      unit: prodForm.unit,
    });

    setProdForm({ name: "", sku: "", price: 0, stock: 0, unit: "cái" });
    setIsProductModalOpen(false);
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
  };

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.sku.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="min-h-[calc(100vh-48px)] bg-zinc-50 p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-semibold text-zinc-900 tracking-tight">
            Kho & Sản phẩm
          </h1>
          <p className="text-xs text-zinc-500">
            Quản lý danh mục hàng hóa, số lượng tồn kho và các kho hàng
          </p>
        </div>

        <button
          onClick={() => {
            if (activeTab === "PRODUCTS") setIsProductModalOpen(true);
            else setIsWarehouseModalOpen(true);
          }}
          className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium flex items-center space-x-1 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{activeTab === "PRODUCTS" ? "Thêm sản phẩm" : "Thêm kho hàng"}</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center space-x-1 border-b border-zinc-200 text-xs">
        <button
          onClick={() => setActiveTab("PRODUCTS")}
          className={`py-2 px-3 border-b-2 font-medium transition-colors ${
            activeTab === "PRODUCTS"
              ? "border-zinc-900 text-zinc-900"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          Sản phẩm ({products.length})
        </button>
        <button
          onClick={() => setActiveTab("WAREHOUSES")}
          className={`py-2 px-3 border-b-2 font-medium transition-colors ${
            activeTab === "WAREHOUSES"
              ? "border-zinc-900 text-zinc-900"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          Kho hàng ({warehouses.length})
        </button>
      </div>

      {/* TAB 1: SẢN PHẨM */}
      {activeTab === "PRODUCTS" && (
        <div className="bg-white rounded-lg border border-zinc-200 overflow-hidden">
          <div className="p-3 border-b border-zinc-200">
            <div className="relative max-w-xs">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm sản phẩm theo tên, SKU..."
                className="w-full pl-8 pr-3 py-1 text-xs bg-zinc-50 border border-zinc-200 rounded text-zinc-800 outline-hidden focus:bg-white"
              />
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-400 space-y-2">
              <p className="font-medium text-zinc-700">Chưa có sản phẩm nào</p>
              <p className="text-[11px] text-zinc-400">
                Thêm sản phẩm để bắt đầu tạo đơn hàng và quản lý tồn kho.
              </p>
              <button
                onClick={() => setIsProductModalOpen(true)}
                className="mt-2 px-3 py-1.5 bg-zinc-900 text-white rounded text-xs font-medium cursor-pointer"
              >
                + Thêm sản phẩm đầu tiên
              </button>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50/70 border-b border-zinc-200 text-zinc-500 font-medium">
                <tr>
                  <th className="py-2.5 px-4">Tên sản phẩm</th>
                  <th className="py-2.5 px-4">Mã SKU</th>
                  <th className="py-2.5 px-4">Giá bán</th>
                  <th className="py-2.5 px-4">Tồn khả dụng</th>
                  <th className="py-2.5 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-50/50">
                    <td className="py-2.5 px-4 font-medium text-zinc-900">{p.name}</td>
                    <td className="py-2.5 px-4 text-zinc-500 font-mono text-[11px]">{p.sku}</td>
                    <td className="py-2.5 px-4 font-medium text-zinc-800">
                      {p.basePrice.toLocaleString("vi-VN")}₫
                    </td>
                    <td className="py-2.5 px-4 text-zinc-700">{p.availableStock} {p.unit}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => {
                          if (confirm(`Bạn có chắc muốn xóa sản phẩm "${p.name}"?`)) {
                            deleteProduct(p.id);
                          }
                        }}
                        className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                        title="Xóa sản phẩm"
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

      {/* TAB 2: KHO HÀNG */}
      {activeTab === "WAREHOUSES" && (
        <div className="bg-white rounded-lg border border-zinc-200 overflow-hidden">
          {warehouses.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-400 space-y-2">
              <p className="font-medium text-zinc-700">Chưa có kho hàng nào</p>
              <p className="text-[11px] text-zinc-400">
                Tạo kho hàng để gán sản phẩm và xuất đơn hàng chính xác.
              </p>
              <button
                onClick={() => setIsWarehouseModalOpen(true)}
                className="mt-2 px-3 py-1.5 bg-zinc-900 text-white rounded text-xs font-medium cursor-pointer"
              >
                + Thêm kho hàng đầu tiên
              </button>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50/70 border-b border-zinc-200 text-zinc-500 font-medium">
                <tr>
                  <th className="py-2.5 px-4">Tên kho</th>
                  <th className="py-2.5 px-4">Mã kho</th>
                  <th className="py-2.5 px-4">Địa chỉ</th>
                  <th className="py-2.5 px-4">Số điện thoại</th>
                  <th className="py-2.5 px-4">Trạng thái</th>
                  <th className="py-2.5 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {warehouses.map((w) => (
                  <tr key={w.id} className="hover:bg-zinc-50/50">
                    <td className="py-2.5 px-4 font-medium text-zinc-900">{w.name}</td>
                    <td className="py-2.5 px-4 text-zinc-500 font-mono text-[11px]">{w.code}</td>
                    <td className="py-2.5 px-4 text-zinc-600 truncate max-w-xs">{w.address || "(Chưa có)"}</td>
                    <td className="py-2.5 px-4 text-zinc-600">{w.phone || "(Chưa có)"}</td>
                    <td className="py-2.5 px-4">
                      {w.isDefault ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-800 font-medium">
                          Kho mặc định
                        </span>
                      ) : (
                        <span className="text-[10px] text-zinc-400">Phụ</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => {
                          if (confirm(`Bạn có chắc muốn xóa kho "${w.name}"?`)) {
                            deleteWarehouse(w.id);
                          }
                        }}
                        className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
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

      {/* Modal: Thêm sản phẩm */}
      {isProductModalOpen && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg border border-zinc-200 max-w-md w-full p-5 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-2.5">
              <h3 className="text-xs font-semibold text-zinc-900">Thêm sản phẩm mới</h3>
              <button
                onClick={() => setIsProductModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-3 text-xs">
              <div>
                <label className="text-zinc-600 block mb-1">Tên sản phẩm *</label>
                <input
                  type="text"
                  required
                  value={prodForm.name}
                  onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                  placeholder="VD: Bột hành sấy lạnh 100g..."
                  className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-zinc-600 block mb-1">Mã SKU</label>
                  <input
                    type="text"
                    value={prodForm.sku}
                    onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })}
                    placeholder="VD: BH-100G"
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-zinc-600 block mb-1">Đơn vị</label>
                  <input
                    type="text"
                    value={prodForm.unit}
                    onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })}
                    placeholder="cái, hộp, gói..."
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-zinc-600 block mb-1">Giá bán (₫) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={prodForm.price || ""}
                    onChange={(e) => setProdForm({ ...prodForm, price: Number(e.target.value) })}
                    placeholder="45000"
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-zinc-600 block mb-1">Tồn kho ban đầu</label>
                  <input
                    type="number"
                    min={0}
                    value={prodForm.stock || ""}
                    onChange={(e) => setProdForm({ ...prodForm, stock: Number(e.target.value) })}
                    placeholder="100"
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-200">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-3 py-1.5 border border-zinc-200 rounded text-xs text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium cursor-pointer"
                >
                  Lưu sản phẩm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Thêm kho hàng */}
      {isWarehouseModalOpen && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg border border-zinc-200 max-w-md w-full p-5 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-2.5">
              <h3 className="text-xs font-semibold text-zinc-900">Thêm kho hàng mới</h3>
              <button
                onClick={() => setIsWarehouseModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWarehouse} className="space-y-3 text-xs">
              <div>
                <label className="text-zinc-600 block mb-1">Tên kho *</label>
                <input
                  type="text"
                  required
                  value={whForm.name}
                  onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                  placeholder="VD: Kho Gia Vị Kinh Môn..."
                  className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-zinc-600 block mb-1">Mã kho</label>
                  <input
                    type="text"
                    value={whForm.code}
                    onChange={(e) => setWhForm({ ...whForm, code: e.target.value })}
                    placeholder="VD: KHO-KM"
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-zinc-600 block mb-1">Số điện thoại</label>
                  <input
                    type="text"
                    value={whForm.phone}
                    onChange={(e) => setWhForm({ ...whForm, phone: e.target.value })}
                    placeholder="09..."
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-zinc-600 block mb-1">Địa chỉ kho</label>
                <input
                  type="text"
                  value={whForm.address}
                  onChange={(e) => setWhForm({ ...whForm, address: e.target.value })}
                  placeholder="Kinh Môn, Hải Dương..."
                  className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                />
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <input
                  type="checkbox"
                  id="whDefault"
                  checked={whForm.isDefault}
                  onChange={(e) => setWhForm({ ...whForm, isDefault: e.target.checked })}
                  className="rounded border-zinc-300"
                />
                <label htmlFor="whDefault" className="text-zinc-700 cursor-pointer">
                  Đặt làm kho xuất hàng mặc định
                </label>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-200">
                <button
                  type="button"
                  onClick={() => setIsWarehouseModalOpen(false)}
                  className="px-3 py-1.5 border border-zinc-200 rounded text-xs text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium cursor-pointer"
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
