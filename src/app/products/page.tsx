"use client";

import React, { useState } from "react";
import {
  Boxes,
  Building2,
  Plus,
  Search,
  Package,
  Layers,
  CheckCircle2,
  Edit2,
  Trash2,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";

export default function ProductsPage() {
  const { products, warehouses } = useCrmStore();
  const [activeTab, setActiveTab] = useState<"PRODUCTS" | "WAREHOUSES">("PRODUCTS");

  return (
    <div className="min-h-[calc(100vh-56px)] bg-[#f8fafc] p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-gray-900 tracking-tight flex items-center space-x-2">
            <Boxes className="w-5 h-5 text-blue-600" />
            <span>Quản Lý Kho Hàng & Sản Phẩm (Poscake Inventory)</span>
          </h1>
          <p className="text-xs text-gray-500">
            Theo dõi tồn kho thực tế, tồn có thể bán và danh mục gia vị sấy lạnh
          </p>
        </div>

        <div className="flex items-center space-x-2">
          {activeTab === "PRODUCTS" ? (
            <button
              onClick={() => alert("Mở form thêm sản phẩm")}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs flex items-center space-x-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Thêm Sản Phẩm Mới</span>
            </button>
          ) : (
            <button
              onClick={() => alert("Mở form thêm kho")}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs flex items-center space-x-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Thêm Kho Hàng Mới</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center space-x-2 border-b border-gray-200">
        <button
          onClick={() => setActiveTab("PRODUCTS")}
          className={`py-2 px-4 text-xs font-bold border-b-2 transition-all flex items-center space-x-1.5 ${
            activeTab === "PRODUCTS"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-gray-500 hover:text-gray-900"
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Danh Sách Sản Phẩm ({products.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("WAREHOUSES")}
          className={`py-2 px-4 text-xs font-bold border-b-2 transition-all flex items-center space-x-1.5 ${
            activeTab === "WAREHOUSES"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-gray-500 hover:text-gray-900"
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Hệ Thống Kho Hàng ({warehouses.length})</span>
        </button>
      </div>

      {/* Content */}
      {activeTab === "PRODUCTS" ? (
        <div className="bg-white rounded-xl border border-gray-200 shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-gray-200 flex items-center justify-between">
            <div className="relative max-w-sm w-full">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Tìm sản phẩm theo tên, SKU..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-gray-200 rounded-md outline-hidden"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-[11px] font-bold text-gray-500 uppercase border-b border-gray-200">
                <tr>
                  <th className="p-3">Sản phẩm</th>
                  <th className="p-3">SKU</th>
                  <th className="p-3">Danh mục</th>
                  <th className="p-3 text-right">Giá bán niêm yết</th>
                  <th className="p-3 text-center">Tồn thực tế</th>
                  <th className="p-3 text-center">Tồn có thể bán</th>
                  <th className="p-3 text-center">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-gray-50/60">
                    <td className="p-3 flex items-center space-x-3">
                      <img
                        src={p.image}
                        alt={p.name}
                        className="w-10 h-10 rounded-lg object-cover ring-1 ring-gray-200"
                      />
                      <div>
                        <span className="font-bold text-gray-900 block">{p.name}</span>
                        <span className="text-[10px] text-gray-400">Đơn vị: {p.unit} • {p.weightGrams}g</span>
                      </div>
                    </td>
                    <td className="p-3 font-semibold text-gray-800">{p.sku}</td>
                    <td className="p-3 font-medium text-gray-600">{p.category}</td>
                    <td className="p-3 text-right font-extrabold text-blue-600">
                      {p.basePrice.toLocaleString("vi-VN")}₫
                    </td>
                    <td className="p-3 text-center font-bold text-gray-700">
                      {p.physicalStock}
                    </td>
                    <td className="p-3 text-center">
                      <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-emerald-100 text-emerald-800">
                        {p.availableStock} hộp
                      </span>
                    </td>
                    <td className="p-3 text-center">
                      <button className="text-gray-400 hover:text-blue-600 p-1">
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {warehouses.map((w) => (
            <div
              key={w.id}
              className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-extrabold text-gray-900">{w.name}</h3>
                    <span className="text-[10px] text-gray-400">Mã kho: {w.code}</span>
                  </div>
                </div>

                {w.isDefault && (
                  <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded border border-emerald-200">
                    Kho Mặc Định
                  </span>
                )}
              </div>

              <div className="text-[11px] space-y-1 text-gray-600 bg-gray-50 p-2.5 rounded-lg border border-gray-100">
                <p>
                  <strong>SĐT kho:</strong> {w.phone}
                </p>
                <p>
                  <strong>Địa chỉ chi tiết:</strong> {w.address}, {w.ward}, {w.district}, {w.province}
                </p>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-gray-100">
                <button
                  onClick={() => alert(`Chỉnh sửa ${w.name}`)}
                  className="px-2.5 py-1 text-xs font-semibold text-gray-700 bg-white border border-gray-200 rounded hover:bg-gray-50"
                >
                  Chỉnh sửa
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
