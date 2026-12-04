"use client";

import React, { useMemo, useState } from "react";
import { X, ArrowLeftRight, AlertTriangle } from "lucide-react";
import { Warehouse } from "@/types";

export interface TransferLine {
  variantId: string;
  qty: number;
}

export interface TransferVariant {
  id: string;
  name: string;
  sku: string;
  stock: number;
  stockByWarehouse?: Record<string, number>;
}

interface TransferStockModalProps {
  productName: string;
  sourceWarehouse: { id: string; name: string };
  warehouses: Warehouse[];
  variants: TransferVariant[];
  onClose: () => void;
  onConfirm: (targetWarehouseId: string, lines: TransferLine[]) => Promise<void>;
}

export function TransferStockModal({
  productName,
  sourceWarehouse,
  warehouses,
  variants,
  onClose,
  onConfirm,
}: TransferStockModalProps) {
  const targets = warehouses.filter((w) => w.id !== sourceWarehouse.id);
  const [targetWarehouseId, setTargetWarehouseId] = useState(targets[0]?.id || "");
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const v of variants) {
      init[v.id] = v.stockByWarehouse?.[sourceWarehouse.id] ?? v.stock ?? 0;
    }
    return init;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sourceStockOf = (v: TransferVariant) => v.stockByWarehouse?.[sourceWarehouse.id] ?? v.stock ?? 0;

  const lines = useMemo(
    () =>
      variants
        .map((v) => ({ variantId: v.id, qty: Math.floor(Number(quantities[v.id]) || 0) }))
        .filter((l) => l.qty > 0),
    [variants, quantities]
  );

  const invalid = variants.some((v) => {
    const q = Math.floor(Number(quantities[v.id]) || 0);
    return q < 0 || q > sourceStockOf(v);
  });

  const handleConfirm = async () => {
    if (!targetWarehouseId) {
      setError("Chưa chọn kho đích.");
      return;
    }
    if (lines.length === 0) {
      setError("Nhập số lượng lớn hơn 0 cho ít nhất 1 mẫu mã.");
      return;
    }
    if (invalid) {
      setError("Số lượng chuyển không được vượt tồn kho ở kho nguồn.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onConfirm(targetWarehouseId, lines);
      onClose();
    } catch (e: any) {
      setError(e.message || "Chuyển kho thất bại");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-[18px] border border-[#D2D2D7] w-full max-w-lg max-h-[85vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
          <h3 className="font-medium text-sm text-[#1D1D1F]">Chuyển kho — {productName}</h3>
          <button
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#515154] rounded-full hover:bg-[#F5F5F7]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-sm">
          {targets.length === 0 ? (
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-[14px] p-3 text-[13px] text-amber-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Hiện chỉ có 1 kho ({sourceWarehouse.name}) nên chưa chuyển được. Thêm kho mới ở tab “Hệ
                thống kho hàng” trước, rồi quay lại đây để chuyển.
              </span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73] mb-1">Kho nguồn</label>
                  <div className="h-10 px-3 border border-zinc-200 bg-[#F5F5F7] rounded-lg flex items-center text-[13px] text-[#515154]">
                    {sourceWarehouse.name}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73] mb-1">Kho đích *</label>
                  <select
                    value={targetWarehouseId}
                    onChange={(e) => setTargetWarehouseId(e.target.value)}
                    className="w-full h-10 px-2 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] bg-white text-[13px]"
                  >
                    {targets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <div className="text-xs font-medium text-[#6E6E73] mb-2">Số lượng chuyển từng mẫu mã</div>
                <div className="space-y-2">
                  {variants.map((v) => {
                    const src = sourceStockOf(v);
                    const q = Math.floor(Number(quantities[v.id]) || 0);
                    return (
                      <div key={v.id} className="flex items-center gap-3 bg-[#F5F5F7] rounded-[14px] px-3 py-2.5">
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-[13px] text-[#1D1D1F] truncate">
                            {v.name} <span className="text-[#86868B] font-normal">· {v.sku}</span>
                          </div>
                          <div className="text-[11px] text-[#6E6E73]">
                            Tồn ở {sourceWarehouse.name}: <span className="tabular-nums font-medium">{src}</span>
                            {q > 0 && (
                              <span>
                                {" "}→ còn lại <span className="tabular-nums font-medium">{src - q}</span>
                              </span>
                            )}
                          </div>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={src}
                          value={quantities[v.id] ?? 0}
                          onChange={(e) =>
                            setQuantities((prev) => ({ ...prev, [v.id]: Number(e.target.value) || 0 }))
                          }
                          className="w-20 h-9 px-2 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] text-right tabular-nums text-[13px] bg-white"
                        />
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#86868B] mt-2">
                  Tổng tồn kho của mẫu mã không đổi — chỉ chuyển số lượng giữa 2 kho. Số lượng chuyển không
                  được vượt tồn kho ở kho nguồn.
                </p>
              </div>
            </>
          )}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-[14px] p-3 text-[13px] text-red-700">
              {error}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
            <button
              onClick={onClose}
              disabled={busy}
              className="h-9 px-4 text-sm font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-full disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              onClick={handleConfirm}
              disabled={busy || targets.length === 0}
              className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium rounded-full flex items-center gap-1.5 disabled:opacity-50"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              {busy ? "Đang chuyển..." : "Chuyển kho"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
