"use client";

import React, { useState } from "react";
import { X, AlertTriangle, Trash2 } from "lucide-react";
import { Order } from "@/types";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";

interface CancelOrderModalProps {
  order: Order;
  onClose: () => void;
  onDone?: () => void;
}

export function CancelOrderModal({ order, onClose, onDone }: CancelOrderModalProps) {
  const { cancelOrder } = useCrmStore(
    useShallow((s) => ({ cancelOrder: s.cancelOrder }))
  );
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ spxAttempted: boolean; spxOk: boolean; spxError?: string } | null>(null);
  const [error, setError] = useState("");

  const code = order.code || (order as any).orderCode || order.id.replace(/^order_/, "");
  const hasSpx = !!order.carrierTrackingCode && order.carrierProvider === "SPX";

  const handleConfirm = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await cancelOrder(order.id, reason);
      if (r.spxError && !r.spxAttempted) {
        // Luật hủy bị chặn (trạng thái không cho phép / không tìm thấy đơn)
        setError(r.spxError);
        setBusy(false);
        return;
      }
      setResult(r);
    } catch (e: any) {
      setError(e.message || "Hủy đơn thất bại");
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    if (result) onDone?.();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-[18px] border border-[#D2D2D7] w-full max-w-md max-h-[85vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
          <h3 className="font-medium text-sm text-[#1D1D1F]">Hủy đơn hàng</h3>
          <button
            onClick={handleClose}
            className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#515154] rounded-full hover:bg-[#F5F5F7]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3.5 text-sm">
          {result ? (
            <>
              <div className="bg-emerald-50 border border-emerald-200 rounded-[14px] p-3 text-[13px] text-emerald-800">
                Đã hủy đơn #{code}. Đơn chuyển sang trạng thái “Đã hủy”.
              </div>
              {result.spxAttempted && (
                <div
                  className={`rounded-[14px] p-3 text-[13px] ${
                    result.spxOk
                      ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                      : "bg-amber-50 border border-amber-200 text-amber-800"
                  }`}
                >
                  {result.spxOk
                    ? "Đã hủy vận đơn SPX kèm theo."
                    : `Không hủy được vận đơn SPX (${result.spxError || "lỗi không rõ"}). Đơn trong app vẫn đã hủy — nhớ hủy vận đơn SPX tay sau.`}
                </div>
              )}
              <div className="flex items-center justify-end pt-1">
                <button
                  onClick={handleClose}
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium rounded-full"
                >
                  Đóng
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="bg-[#F5F5F7] rounded-[14px] p-3 text-[13px] space-y-1">
                <div>
                  Mã đơn: <span className="font-medium">#{code}</span>
                </div>
                <div>
                  Khách: <span className="font-medium">{order.customerName || "—"}</span>
                  {order.customerPhone ? ` · ${order.customerPhone}` : ""}
                </div>
                <div>
                  Tổng tiền:{" "}
                  <span className="font-medium tabular-nums">
                    {(order.totalAmount ?? 0).toLocaleString("vi-VN")}đ
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-[14px] p-3 text-[13px] text-amber-800">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Chỉ hủy được đơn đang chờ lấy hàng. Đơn đã hủy không khôi phục được.
                  {hasSpx &&
                    " Đơn này đã có vận đơn SPX — hệ thống sẽ thử hủy vận đơn trước khi hủy đơn."}
                </span>
              </div>
              {hasSpx && (
                <p className="text-xs text-[#6E6E73]">
                  Mã vận đơn SPX: <span className="font-medium text-[#1D1D1F]">{order.carrierTrackingCode}</span>
                  {" — "}nếu SPX chưa cấu hình xong thì đơn trong app vẫn được hủy, vận đơn SPX cần hủy
                  tay sau.
                </p>
              )}
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Lý do hủy (không bắt buộc)</label>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="VD: khách đổi ý, hết hàng, sai địa chỉ..."
                  className="w-full p-2.5 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] resize-none text-sm"
                />
              </div>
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
                  Không hủy
                </button>
                <button
                  onClick={handleConfirm}
                  disabled={busy}
                  className="h-9 px-4 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-full flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {busy ? "Đang hủy..." : "Xác nhận hủy đơn"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
