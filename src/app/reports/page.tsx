"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Scale, CheckCircle2, Clock3, Truck, Ban } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import type { Order } from "@/types";

const formatVND = (n?: number) => `${(n ?? 0).toLocaleString("vi-VN")}đ`;

const formatDate = (iso?: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
};

// Chỉ đơn đã giao / đã thanh toán mới có tiền thu hộ để đối soát.
// Đơn hủy / hoàn hàng không thu COD nên loại khỏi tổng cần đối soát.
const COD_COLLECTABLE = new Set(["DELIVERED", "PAID"]);
const COD_EXCLUDED = new Set(["CANCELLED", "RETURNED"]);

const STATUS_LABEL: Record<string, string> = {
  NEW: "Mới",
  PENDING_STOCK: "Chờ nhập kho",
  CONFIRMED: "Đã xác nhận",
  PACKING: "Đang đóng gói",
  WAITING_SHIPPER: "Chờ lấy hàng",
  SHIPPED: "Đã gửi hàng",
  DELIVERED: "Đã giao",
  PAID: "Đã thanh toán",
  RETURNING: "Đang hoàn",
  EXCHANGING: "Đổi hàng",
  PARTIAL_RETURN: "Hoàn một phần",
  RETURNED: "Đã hoàn",
  CANCELLED: "Đã hủy",
};

type RangeKey = "ALL" | "TODAY" | "7D" | "30D" | "MONTH";

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: "ALL", label: "Toàn thời gian" },
  { key: "TODAY", label: "Hôm nay" },
  { key: "7D", label: "7 ngày qua" },
  { key: "30D", label: "30 ngày qua" },
  { key: "MONTH", label: "Tháng này" },
];

function inRange(iso: string, range: RangeKey): boolean {
  if (range === "ALL") return true;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === "TODAY") return d >= startOfToday;
  if (range === "7D") return d >= new Date(startOfToday.getTime() - 6 * 86400000);
  if (range === "30D") return d >= new Date(startOfToday.getTime() - 29 * 86400000);
  if (range === "MONTH") return d >= new Date(now.getFullYear(), now.getMonth(), 1);
  return true;
}

export default function ReportsPage() {
  const { orders, updateOrderInfo, fetchOrders } = useCrmStore(
    useShallow((s) => ({ orders: s.orders, updateOrderInfo: s.updateOrderInfo, fetchOrders: s.fetchOrders }))
  );
  useEffect(() => { void fetchOrders(); }, [fetchOrders]);
  const [range, setRange] = useState<RangeKey>("ALL");
  const [tab, setTab] = useState<"ALL" | "PENDING" | "DONE">("ALL");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders
      .filter((o) => inRange(o.createdAt, range))
      .filter((o) => {
        if (tab === "PENDING") return !o.reconciled && COD_COLLECTABLE.has(o.status);
        if (tab === "DONE") return !!o.reconciled;
        return true;
      })
      .filter((o) => {
        if (!q) return true;
        return [o.orderCode, o.code, o.customerName, o.customerPhone, o.carrierTrackingCode]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      })
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [orders, range, tab, query]);

  const summary = useMemo(() => {
    const scoped = orders.filter((o) => inRange(o.createdAt, range));
    const collectable = scoped.filter(
      (o) => o.paymentMethod === "COD" && COD_COLLECTABLE.has(o.status)
    );
    const pending = collectable.filter((o) => !o.reconciled);
    const done = collectable.filter((o) => o.reconciled);
    const codPending = pending.reduce((s, o) => s + (o.codAmount ?? 0), 0);
    const codDone = done.reduce((s, o) => s + (o.codAmount ?? 0), 0);
    // Phí vận chuyển: ưu tiên phí ĐVVC đã ghi (carrierFee), chưa có thì lấy phí ship của đơn.
    // SPX chưa gọi thật nên đây là phí đã ghi trong đơn, chưa phải số đối soát từ ĐVVC.
    const shipFee = collectable.reduce(
      (s, o) => s + (o.carrierFee ?? o.shippingFee ?? 0),
      0
    );
    return { codPending, codDone, shipFee, pendingCount: pending.length, doneCount: done.length };
  }, [orders, range]);

  const toggleReconciled = async (order: Order) => {
    setBusyId(order.id);
    try {
      if (order.reconciled) {
        await updateOrderInfo(order.id, { reconciled: false, reconciledAt: "" });
      } else {
        await updateOrderInfo(order.id, {
          reconciled: true,
          reconciledAt: new Date().toISOString(),
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const markAllDelivered = async () => {
    const targets = filtered.filter(
      (o) => !o.reconciled && COD_COLLECTABLE.has(o.status) && o.paymentMethod === "COD"
    );
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      for (const o of targets) {
        await updateOrderInfo(o.id, {
          reconciled: true,
          reconciledAt: new Date().toISOString(),
        });
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const pendingInView = filtered.filter(
    (o) => !o.reconciled && COD_COLLECTABLE.has(o.status) && o.paymentMethod === "COD"
  ).length;

  return (
    <div className="min-h-[calc(100vh-56px)] bg-white p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90">
        <div>
          <h1 className="text-[17px] font-medium text-[#1D1D1F] tracking-tight">Đối soát</h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Đối chiếu tiền thu hộ (COD) và phí vận chuyển theo trạng thái đơn — tính trên đơn thật trong app
          </p>
        </div>
        <button
          onClick={markAllDelivered}
          disabled={bulkBusy || pendingInView === 0}
          className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-40 text-white rounded-full text-sm font-medium transition-all active:scale-[0.98] cursor-pointer"
        >
          {bulkBusy ? "Đang đánh dấu…" : `Đối soát hết ${pendingInView} đơn đã giao`}
        </button>
      </div>

      <div className="bg-[#FFF8E6] border border-[#F0D9A0] rounded-[18px] p-4 text-[13px] leading-relaxed text-[#5C4A12]">
        SPX chưa gọi thật nên trang này chưa có số đối soát từ đơn vị vận chuyển. Số dưới đây đối
        chiếu theo trạng thái đơn và số tiền đã ghi trong đơn (COD, phí ship). Khi SPX chạy thật,
        so thêm cột phí ĐVVC với bảng kê của SPX rồi mới chốt.
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#F5F5F7] rounded-[18px] border border-[#D2D2D7]/90 p-4">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
            <Clock3 className="w-4 h-4" /> COD chờ đối soát
          </div>
          <div className="text-lg font-medium tabular-nums text-[#1D1D1F] mt-1">
            {formatVND(summary.codPending)}
          </div>
          <div className="text-xs text-[#6E6E73] mt-0.5">{summary.pendingCount} đơn đã giao</div>
        </div>
        <div className="bg-[#F5F5F7] rounded-[18px] border border-[#D2D2D7]/90 p-4">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
            <CheckCircle2 className="w-4 h-4" /> COD đã đối soát
          </div>
          <div className="text-lg font-medium tabular-nums text-[#1D1D1F] mt-1">
            {formatVND(summary.codDone)}
          </div>
          <div className="text-xs text-[#6E6E73] mt-0.5">{summary.doneCount} đơn</div>
        </div>
        <div className="bg-[#F5F5F7] rounded-[18px] border border-[#D2D2D7]/90 p-4">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
            <Truck className="w-4 h-4" /> Phí vận chuyển đã ghi
          </div>
          <div className="text-lg font-medium tabular-nums text-[#1D1D1F] mt-1">
            {formatVND(summary.shipFee)}
          </div>
          <div className="text-xs text-[#6E6E73] mt-0.5">Đơn đã giao / đã thanh toán</div>
        </div>
        <div className="bg-[#F5F5F7] rounded-[18px] border border-[#D2D2D7]/90 p-4">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
            <Scale className="w-4 h-4" /> Chênh lệch cần kiểm tra
          </div>
          <div className="text-lg font-medium tabular-nums text-[#1D1D1F] mt-1">
            {formatVND(summary.codPending - summary.shipFee)}
          </div>
          <div className="text-xs text-[#6E6E73] mt-0.5">COD chờ đối soát trừ phí ship đã ghi</div>
        </div>
      </div>

      <div className="bg-white rounded-[18px] border border-[#D2D2D7]/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {RANGE_OPTIONS.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              className={`h-8 px-3 rounded-full text-[13px] font-medium cursor-pointer ${
                range === r.key
                  ? "bg-[#0071E3] text-white"
                  : "bg-[#F5F5F7] text-[#424245] hover:bg-[#E8E8ED]"
              }`}
            >
              {r.label}
            </button>
          ))}
          <div className="flex rounded-full bg-[#F5F5F7] p-0.5 ml-auto">
            {(
              [
                ["ALL", "Tất cả"],
                ["PENDING", "Chưa đối soát"],
                ["DONE", "Đã đối soát"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`h-7 px-3 rounded-full text-[13px] font-medium cursor-pointer ${
                  tab === key ? "bg-white shadow-sm text-[#1D1D1F]" : "text-[#6E6E73]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm mã đơn, tên, SĐT, mã vận đơn…"
            className="h-9 px-3.5 rounded-full bg-[#F5F5F7] text-sm text-[#1D1D1F] outline-none w-full sm:w-64 placeholder:text-[#8E8E93]"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#6E6E73]">
            Không có đơn nào khớp bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="text-left text-xs text-[#6E6E73] border-b border-[#D2D2D7]/70">
                  <th className="py-2.5 px-3 font-medium">Đơn</th>
                  <th className="py-2.5 px-3 font-medium">Khách hàng</th>
                  <th className="py-2.5 px-3 font-medium">Trạng thái</th>
                  <th className="py-2.5 px-3 font-medium text-right">COD cần thu</th>
                  <th className="py-2.5 px-3 font-medium text-right">Phí ship đã ghi</th>
                  <th className="py-2.5 px-3 font-medium">Vận đơn</th>
                  <th className="py-2.5 px-3 font-medium">Đối soát</th>
                  <th className="py-2.5 px-3" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((o) => {
                  const excluded = COD_EXCLUDED.has(o.status);
                  const collectable = COD_COLLECTABLE.has(o.status) && o.paymentMethod === "COD";
                  return (
                    <tr key={o.id} className="border-b border-[#F5F5F7] last:border-0">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#1D1D1F]">{o.orderCode || o.code || "—"}</div>
                        <div className="text-xs text-[#6E6E73]">{formatDate(o.createdAt)}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#1D1D1F]">{o.customerName}</div>
                        <div className="text-xs text-[#6E6E73]">{o.customerPhone}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[#424245]">
                        {STATUS_LABEL[o.status] || o.status}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-medium">
                        {o.paymentMethod !== "COD"
                          ? "Chuyển khoản"
                          : excluded
                            ? "—"
                            : formatVND(o.codAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {excluded ? "—" : formatVND(o.carrierFee ?? o.shippingFee)}
                      </td>
                      <td className="py-2.5 px-3 text-[#424245]">
                        <div className="text-xs">{o.carrierProvider || "—"}</div>
                        <div className="text-xs text-[#6E6E73]">{o.carrierTrackingCode || ""}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {!collectable ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-[#6E6E73]">
                            <Ban className="w-3.5 h-3.5" /> Không đối soát
                          </span>
                        ) : o.reconciled ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Đã đối soát
                            {o.reconciledAt ? ` · ${formatDate(o.reconciledAt)}` : ""}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600">
                            <Clock3 className="w-3.5 h-3.5" /> Chưa đối soát
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {collectable && (
                          <button
                            onClick={() => toggleReconciled(o)}
                            disabled={busyId === o.id}
                            className="h-8 px-3 rounded-full text-[13px] font-medium cursor-pointer bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#1D1D1F] disabled:opacity-50"
                          >
                            {busyId === o.id
                              ? "Đang lưu…"
                              : o.reconciled
                                ? "Bỏ đối soát"
                                : "Đánh dấu đã đối soát"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
