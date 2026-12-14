"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Scale, CheckCircle2, Clock3, Truck, Ban } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import type { Order } from "@/types";
import {
  isCodCollectable,
  orderStatusLabel,
  type ReconciliationSummary,
} from "@/lib/reportMetrics";

const formatVND = (n?: number) => `${(n ?? 0).toLocaleString("vi-VN")}đ`;

const formatDate = (iso?: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
};

// Chỉ đơn COD đã giao / đã thanh toán mới có tiền thu hộ để đối soát
// (isCodCollectable trong reportMetrics). Đơn hủy / hoàn / chuyển khoản
// không nằm trong phạm vi đối soát COD.
const COD_EXCLUDED = new Set(["CANCELLED", "RETURNED"]);

type RangeKey = "ALL" | "TODAY" | "7D" | "30D" | "MONTH";

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: "ALL", label: "Toàn thời gian" },
  { key: "TODAY", label: "Hôm nay" },
  { key: "7D", label: "7 ngày qua" },
  { key: "30D", label: "30 ngày qua" },
  { key: "MONTH", label: "Tháng này" },
];

function rangeStartDate(range: RangeKey): string | undefined {
  if (range === "ALL") return undefined;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start =
    range === "TODAY"
      ? startOfToday
      : range === "7D"
        ? new Date(startOfToday.getTime() - 6 * 86400000)
        : range === "30D"
          ? new Date(startOfToday.getTime() - 29 * 86400000)
          : new Date(now.getFullYear(), now.getMonth(), 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
}

const EMPTY_SUMMARY: ReconciliationSummary = {
  codPending: 0, codDone: 0, pendingCount: 0, doneCount: 0,
  shipFeePending: 0, shipFeeTotal: 0, expectedNetPending: 0,
};

export default function ReportsPage() {
  const { updateOrderInfo, fetchOrdersSummary } = useCrmStore(
    useShallow((s) => ({ updateOrderInfo: s.updateOrderInfo, fetchOrdersSummary: s.fetchOrdersSummary }))
  );
  const [range, setRange] = useState<RangeKey>("ALL");
  const [tab, setTab] = useState<"ALL" | "PENDING" | "DONE" | "RETURNS">("ALL");
  const [returnCounts, setReturnCounts] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Danh sach phan trang phia server (toi da 200 don moi nhat khop loc);
  // so tong hop doi soat lay tu /api/orders/summary theo khoang ngay,
  // khong tai toan bo don ve client nua.
  const [filtered, setFiltered] = useState<Order[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [summary, setSummary] = useState<ReconciliationSummary>(EMPTY_SUMMARY);

  const reload = useCallback(async () => {
    const dateFrom = rangeStartDate(range);
    const params = new URLSearchParams({ page: "1", pageSize: "200" });
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (query.trim()) params.set("q", query.trim());
    if (tab === "RETURNS") {
      params.set("status", "RETURNING,PARTIAL_RETURN,RETURNED");
    } else if (tab !== "ALL") {
      params.set("status", "DELIVERED,PAID");
      params.set("paymentMethod", "COD");
      params.set("reconciled", tab === "DONE" ? "true" : "false");
    }
    const [listRes, summaryData] = await Promise.all([
      fetch(`/api/orders?${params.toString()}`).then((r) => r.json()).catch(() => null),
      fetchOrdersSummary({ dateFrom, recentLimit: 0 }),
    ]);
    if (listRes?.success && Array.isArray(listRes.data)) {
      setFiltered(listRes.data as Order[]);
      setListTotal(typeof listRes.meta?.total === "number" ? listRes.meta.total : listRes.data.length);
    }
    if (summaryData) {
      setSummary(summaryData.reconciliation);
      setReturnCounts(summaryData.countsByStatus || {});
    }
  }, [range, tab, query, fetchOrdersSummary]);

  useEffect(() => {
    const timer = setTimeout(() => { void reload(); }, query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [reload, query]);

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
      await reload();
    } finally {
      setBusyId(null);
    }
  };

  const markAllDelivered = async () => {
    const targets = filtered.filter((o) => !o.reconciled && isCodCollectable(o));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      for (const o of targets) {
        await updateOrderInfo(o.id, {
          reconciled: true,
          reconciledAt: new Date().toISOString(),
        });
      }
      await reload();
    } finally {
      setBulkBusy(false);
    }
  };

  const pendingInView = filtered.filter(
    (o) => !o.reconciled && isCodCollectable(o)
  ).length;

  return (
    <div className="min-h-[calc(100vh-56px)] bg-white p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90">
        <div>
          <h1 className="text-[17px] font-medium text-[#1D1D1F] tracking-tight">Đối soát</h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Đối chiếu tiền thu hộ (COD) và phí vận chuyển của đơn COD đã giao/đã thanh toán — khoảng thời gian lọc theo ngày tạo đơn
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
            {formatVND(summary.shipFeeTotal)}
          </div>
          <div className="text-xs text-[#6E6E73] mt-0.5">Đơn đã giao / đã thanh toán</div>
        </div>
        <div className="bg-[#F5F5F7] rounded-[18px] border border-[#D2D2D7]/90 p-4">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
            <Scale className="w-4 h-4" /> Chênh lệch cần kiểm tra
          </div>
          <div className="text-lg font-medium tabular-nums text-[#1D1D1F] mt-1">
            {formatVND(summary.expectedNetPending)}
          </div>
          <div className="text-xs text-[#6E6E73] mt-0.5">COD chờ đối soát trừ phí ship của chính nhóm chờ</div>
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
                ["RETURNS", `Hoàn hàng (${(returnCounts.RETURNING || 0) + (returnCounts.PARTIAL_RETURN || 0) + (returnCounts.RETURNED || 0)})`],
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

        {listTotal > filtered.length && (
          <div className="text-xs text-amber-700">
            Đang hiển thị {filtered.length}/{listTotal} đơn mới nhất khớp bộ lọc. Thu hẹp khoảng thời gian hoặc tìm kiếm để xem phần còn lại; số tổng hợp ở trên vẫn tính đủ toàn bộ.
          </div>
        )}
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
                  const collectable = isCodCollectable(o);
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
                        {orderStatusLabel(o.status)}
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
