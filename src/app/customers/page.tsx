"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  Users,
  Phone,
  Mail,
  MapPin,
  Calendar,
  X,
  Pencil,
  Ban,
  ExternalLink,
  MessageSquare,
} from "lucide-react";
import Link from "next/link";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { Customer, Order } from "@/types";
import { CustomerAvatar } from "@/components/conversations/CustomerAvatar";
import { detectCarrier } from "@/lib/phoneHelpers";
import { safeFacebookUrl } from "@/lib/facebookUrlHelper";

const formatVND = (n?: number) => `${(n ?? 0).toLocaleString("vi-VN")}đ`;

function normalizePhone(p?: string) {
  const d = (p || "").replace(/\D/g, "");
  return d.length > 9 ? d.slice(-9) : d;
}

function fmtDate(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

type FilterKey = "ALL" | "HAS_ORDER" | "NO_ORDER" | "HAS_RETURN" | "HAS_PHONE" | "BLACKLISTED";
type SortKey = "RECENT" | "SPENT" | "NAME";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "ALL", label: "Tất cả" },
  { key: "HAS_ORDER", label: "Có đơn" },
  { key: "NO_ORDER", label: "Chưa có đơn" },
  { key: "HAS_RETURN", label: "Có đơn hoàn" },
  { key: "HAS_PHONE", label: "Có SĐT" },
  { key: "BLACKLISTED", label: "Bị chặn" },
];

export default function CustomersPage() {
  const { customers, orders, loadAllInitialData, updateCustomer, fetchOrders } = useCrmStore(
    useShallow((s) => ({ customers: s.customers, orders: s.orders, loadAllInitialData: s.loadAllInitialData, updateCustomer: s.updateCustomer, fetchOrders: s.fetchOrders }))
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [sort, setSort] = useState<SortKey>("RECENT");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editDob, setEditDob] = useState("");
  const [editGender, setEditGender] = useState<"MALE" | "FEMALE" | "OTHER">("FEMALE");
  const [editAddress, setEditAddress] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editBlacklisted, setEditBlacklisted] = useState(false);
  const [editBadReason, setEditBadReason] = useState("");

  useEffect(() => {
    loadAllInitialData(false, { includeConversations: true });
    void fetchOrders();
  }, [loadAllInitialData, fetchOrders]);

  const customerList = useMemo(() => Object.values(customers), [customers]);

  // Thống kê từng khách tính từ đơn thật (không dùng số 0 lưu sẵn trong hồ sơ)
  const statsByCustomer = useMemo(() => {
    const map = new Map<
      string,
      { orderCount: number; totalSpent: number; returnedCount: number; lastOrderAt: string }
    >();
    const ensure = (id: string) => {
      if (!map.has(id)) map.set(id, { orderCount: 0, totalSpent: 0, returnedCount: 0, lastOrderAt: "" });
      return map.get(id)!;
    };
    for (const c of customerList) {
      const s = ensure(c.id);
      s.returnedCount = Math.max(s.returnedCount, c.returnHistory?.length || c.returnCount || 0);
    }
    for (const o of orders) {
      if (!o) continue;
      const targetId =
        o.customerId && customers[o.customerId]
          ? o.customerId
          : customerList.find((c) => normalizePhone(c.phone) && normalizePhone(c.phone) === normalizePhone(o.customerPhone))?.id;
      if (!targetId) continue;
      const s = ensure(targetId);
      if (o.status === "CANCELLED") continue;
      s.orderCount += 1;
      s.totalSpent += o.totalAmount ?? o.codAmount ?? 0;
      if (["RETURNING", "PARTIAL_RETURN", "RETURNED"].includes(o.status) && !(customers[targetId]?.returnHistory?.length)) s.returnedCount += 1;
      const t = o.createdAt || "";
      if (t && (!s.lastOrderAt || t > s.lastOrderAt)) s.lastOrderAt = t;
    }
    return map;
  }, [orders, customers, customerList]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = customerList.filter((c) => {
      if (filter === "HAS_ORDER" && (statsByCustomer.get(c.id)?.orderCount || 0) === 0) return false;
      if (filter === "NO_ORDER" && (statsByCustomer.get(c.id)?.orderCount || 0) > 0) return false;
      if (filter === "HAS_RETURN" && (statsByCustomer.get(c.id)?.returnedCount || 0) === 0) return false;
      if (filter === "HAS_PHONE" && !c.phone?.trim()) return false;
      if (filter === "BLACKLISTED" && !c.isBlacklisted) return false;
      if (!q) return true;
      return (
        (c.name || "").toLowerCase().includes(q) ||
        (c.phone || "").includes(q) ||
        (c.fullAddress || c.detailAddress || "").toLowerCase().includes(q)
      );
    });
    list = [...list].sort((a, b) => {
      if (sort === "NAME") return (a.name || "").localeCompare(b.name || "", "vi");
      if (sort === "SPENT")
        return (statsByCustomer.get(b.id)?.totalSpent || 0) - (statsByCustomer.get(a.id)?.totalSpent || 0);
      const ta = statsByCustomer.get(a.id)?.lastOrderAt || "";
      const tb = statsByCustomer.get(b.id)?.lastOrderAt || "";
      return tb.localeCompare(ta);
    });
    return list;
  }, [customerList, filter, searchQuery, sort, statsByCustomer]);

  const totalCustomers = customerList.length;
  const customersWithOrders = customerList.filter((c) => (statsByCustomer.get(c.id)?.orderCount || 0) > 0).length;
  const totalSpentAll = customerList.reduce((s, c) => s + (statsByCustomer.get(c.id)?.totalSpent || 0), 0);
  const recent30 = customerList.filter((c) => {
    const t = statsByCustomer.get(c.id)?.lastOrderAt || "";
    if (!t) return false;
    return Date.now() - new Date(t).getTime() < 30 * 24 * 60 * 60 * 1000;
  }).length;

  const selected = selectedId ? customers[selectedId] : null;
  const selectedStats = selected ? statsByCustomer.get(selected.id) : null;
  const selectedOrders = useMemo(() => {
    if (!selected) return [] as Order[];
    return orders
      .filter(
        (o) =>
          o.customerId === selected.id ||
          (normalizePhone(o.customerPhone) && normalizePhone(o.customerPhone) === normalizePhone(selected.phone))
      )
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }, [selected, orders]);

  const openEdit = (c: Customer) => {
    setEditName(c.name || "");
    setEditPhone(c.phone || "");
    setEditEmail(c.email || "");
    setEditDob(c.dob || "");
    setEditGender(c.gender || "FEMALE");
    setEditAddress(c.fullAddress || c.detailAddress || "");
    setEditNotes(c.notes || "");
    setEditBlacklisted(!!c.isBlacklisted);
    setEditBadReason(c.badReportReason || "");
    setIsEditOpen(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    updateCustomer(selected.id, {
      name: editName.trim(),
      phone: editPhone.trim(),
      email: editEmail.trim(),
      dob: editDob.trim(),
      gender: editGender,
      fullAddress: editAddress.trim(),
      detailAddress: editAddress.trim(),
      notes: editNotes.trim(),
      isBlacklisted: editBlacklisted,
      badReportReason: editBlacklisted ? editBadReason.trim() : "",
    });
    setIsEditOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#f8fafc] text-[#1D1D1F] select-none overflow-hidden">
      {/* Header */}
      <div className="bg-white border-b border-[#D2D2D7] px-4 py-4 sm:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-[17px] font-medium text-[#1D1D1F]">Khách hàng</h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Hồ sơ khách từ hội thoại Facebook và đơn hàng — tổng chi, số đơn và lần mua cuối tính từ đơn thật
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="bg-[#F5F5F7] rounded-[18px] px-4 py-2 text-center">
            <div className="text-base font-medium tabular-nums">{totalCustomers}</div>
            <div className="text-[11px] text-[#6E6E73]">Tổng khách</div>
          </div>
          <div className="bg-[#F5F5F7] rounded-[18px] px-4 py-2 text-center">
            <div className="text-base font-medium tabular-nums">{customersWithOrders}</div>
            <div className="text-[11px] text-[#6E6E73]">Khách có đơn</div>
          </div>
          <div className="bg-[#F5F5F7] rounded-[18px] px-4 py-2 text-center">
            <div className="text-base font-medium tabular-nums">{formatVND(totalSpentAll)}</div>
            <div className="text-[11px] text-[#6E6E73]">Tổng chi</div>
          </div>
          <div className="bg-[#F5F5F7] rounded-[18px] px-4 py-2 text-center">
            <div className="text-base font-medium tabular-nums">{recent30}</div>
            <div className="text-[11px] text-[#6E6E73]">Mua trong 30 ngày</div>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white border-b border-[#D2D2D7] px-4 py-2 flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative w-72 max-w-full">
          <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm tên, SĐT, địa chỉ..."
            className="w-full pl-8 pr-3 h-9 border border-[#D2D2D7] rounded-lg text-sm text-[#1D1D1F] outline-none focus:border-[#0071E3]"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`h-8 px-3 rounded-full text-xs whitespace-nowrap transition-colors ${
                filter === f.key
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] font-medium"
                  : "border border-transparent text-[#515154] hover:bg-[#F5F5F7]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="ml-auto h-9 px-2.5 border border-[#D2D2D7] rounded-lg bg-white text-xs text-[#424245] outline-none"
        >
          <option value="RECENT">Mua gần nhất</option>
          <option value="SPENT">Tổng chi cao nhất</option>
          <option value="NAME">Tên A–Z</option>
        </select>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto bg-white">
        {filtered.length === 0 ? (
          <div className="py-16 text-center">
            <Users className="w-8 h-8 text-[#D2D2D7] mx-auto mb-2" />
            <p className="text-sm text-[#6E6E73]">
              {customerList.length === 0
                ? "Chưa có khách hàng nào — đồng bộ hội thoại Facebook để nạp danh sách khách."
                : "Không tìm thấy khách hàng nào phù hợp bộ lọc."}
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-white text-[#6E6E73] border-b border-[#D2D2D7] sticky top-0">
              <tr>
                <th className="py-2.5 px-4 font-medium">Khách hàng</th>
                <th className="py-2.5 px-3 font-medium">SĐT</th>
                <th className="py-2.5 px-3 font-medium">Địa chỉ</th>
                <th className="py-2.5 px-3 font-medium text-right">Số đơn</th>
                <th className="py-2.5 px-3 font-medium text-right">Tổng chi</th>
                <th className="py-2.5 px-3 font-medium text-right">Đơn hoàn</th>
                <th className="py-2.5 px-3 font-medium">Lần mua cuối</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8E8ED]">
              {filtered.map((c) => {
                const s = statsByCustomer.get(c.id);
                const carrier = c.phone ? detectCarrier(c.phone) : "";
                return (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    className="hover:bg-[#F5F5F7]/70 transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <CustomerAvatar name={c.name} avatar={c.avatar} customerId={c.id} sizeClassName="w-8 h-8" showBadge={false} clickable={false} />
                        <div>
                          <div className="font-medium text-[13px] text-[#1D1D1F] flex items-center gap-1.5">
                            {c.name || "Khách Facebook"}
                            {(s?.returnedCount || 0) > 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-50 text-red-600 border border-red-200">
                                Hoàn {s?.returnedCount} đơn
                              </span>
                            )}
                            {c.isBlacklisted && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-50 text-red-600 border border-red-200">
                                Bị chặn
                              </span>
                            )}
                          </div>
                          {safeFacebookUrl(c.fbProfileUrl) && (
                            <a
                              href={safeFacebookUrl(c.fbProfileUrl) || undefined}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="text-[11px] text-[#0071E3] hover:underline flex items-center gap-0.5"
                            >
                              Trang cá nhân <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      {c.phone ? (
                        <span className="tabular-nums">
                          {c.phone} {carrier && carrier !== "Khác" && <span className="text-[#86868B]">· {carrier}</span>}
                        </span>
                      ) : (
                        <span className="text-[#86868B]">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 max-w-[280px] truncate text-[#515154]">
                      {c.fullAddress || c.detailAddress || "—"}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{s?.orderCount ?? 0}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-medium">{formatVND(s?.totalSpent)}</td>
                    <td className={`py-2.5 px-3 text-right tabular-nums ${(s?.returnedCount || 0) > 0 ? "font-semibold text-red-600" : ""}`}>{s?.returnedCount ?? 0}</td>
                    <td className="py-2.5 px-3 text-[#515154]">{fmtDate(s?.lastOrderAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Detail modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#D2D2D7] w-full max-w-lg max-h-[85vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between sticky top-0 bg-white rounded-t-[18px]">
              <div className="flex items-center gap-3">
                <CustomerAvatar name={selected.name} avatar={selected.avatar} customerId={selected.id} sizeClassName="w-11 h-11" showBadge={false} clickable={false} />
                <div>
                  <h3 className="font-medium text-[15px] text-[#1D1D1F]">{selected.name || "Khách Facebook"}</h3>
                  <p className="text-xs text-[#6E6E73]">Hồ sơ khách hàng</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#515154] rounded-full hover:bg-[#F5F5F7]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-[#F5F5F7] rounded-[14px] p-3">
                  <div className="text-[#6E6E73] mb-0.5">Số đơn</div>
                  <div className="text-base font-medium tabular-nums">{selectedStats?.orderCount ?? 0}</div>
                </div>
                <div className="bg-[#F5F5F7] rounded-[14px] p-3">
                  <div className="text-[#6E6E73] mb-0.5">Tổng chi</div>
                  <div className="text-base font-medium tabular-nums">{formatVND(selectedStats?.totalSpent)}</div>
                </div>
                <div className="bg-[#F5F5F7] rounded-[14px] p-3">
                  <div className="text-[#6E6E73] mb-0.5">Đơn hoàn</div>
                  <div className="text-base font-medium tabular-nums">{selectedStats?.returnedCount ?? 0}</div>
                </div>
                <div className="bg-[#F5F5F7] rounded-[14px] p-3">
                  <div className="text-[#6E6E73] mb-0.5">Lần mua cuối</div>
                  <div className="text-base font-medium">{fmtDate(selectedStats?.lastOrderAt)}</div>
                </div>
              </div>
              <div className="space-y-2 text-[13px]">
                <div className="flex items-center gap-2 text-[#424245]">
                  <Phone className="w-3.5 h-3.5 text-[#86868B] shrink-0" />
                  <span>{selected.phone || "—"}</span>
                  {selected.phone && <span className="text-[#86868B]">· {detectCarrier(selected.phone)}</span>}
                </div>
                {selected.email && (
                  <div className="flex items-center gap-2 text-[#424245]">
                    <Mail className="w-3.5 h-3.5 text-[#86868B] shrink-0" />
                    <span>{selected.email}</span>
                  </div>
                )}
                <div className="flex items-start gap-2 text-[#424245]">
                  <MapPin className="w-3.5 h-3.5 text-[#86868B] shrink-0 mt-0.5" />
                  <span>{selected.fullAddress || selected.detailAddress || "—"}</span>
                </div>
                {(selected.dob || selected.gender) && (
                  <div className="flex items-center gap-2 text-[#424245]">
                    <Calendar className="w-3.5 h-3.5 text-[#86868B] shrink-0" />
                    <span>
                      {selected.gender === "MALE" ? "Nam" : selected.gender === "OTHER" ? "Khác" : selected.gender === "FEMALE" ? "Nữ" : ""}
                      {selected.dob ? ` · Sinh ${fmtDate(selected.dob)}` : ""}
                    </span>
                  </div>
                )}
                {selected.notes && <div className="text-[#515154]">Ghi chú: {selected.notes}</div>}
                {selected.isBlacklisted && (
                  <div className="flex items-center gap-2 text-red-600">
                    <Ban className="w-3.5 h-3.5 shrink-0" />
                    <span>Bị chặn{selected.badReportReason ? ` — ${selected.badReportReason}` : ""}</span>
                  </div>
                )}
              </div>
              {(selected.returnHistory?.length || 0) > 0 && (
                <div className="rounded-[14px] border border-red-200 bg-red-50 p-3">
                  <div className="text-xs font-semibold text-red-700 mb-2">
                    Lịch sử hoàn hàng ({selected.returnHistory?.length})
                  </div>
                  <div className="space-y-1.5">
                    {selected.returnHistory?.map((h) => (
                      <div key={h.id} className="text-xs text-red-900">
                        <span className="font-semibold">Đơn {h.orderCode}</span>
                        {" · "}
                        {h.status === "RETURNING" ? "Đang hoàn hàng" : h.status === "PARTIAL_RETURN" ? "Hoàn 1 phần" : "Đã hoàn hàng"}
                        {h.returnedAt ? ` · ${fmtDate(h.returnedAt)}` : ""}
                        {h.trackingCode ? ` · ${h.trackingCode}` : ""}
                        {h.reason ? <div className="text-red-700 mt-0.5">{h.reason}</div> : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <div className="text-xs font-medium text-[#6E6E73] mb-2">Lịch sử đơn hàng ({selectedOrders.length})</div>
                {selectedOrders.length === 0 ? (
                  <p className="text-xs text-[#86868B]">Chưa có đơn hàng nào.</p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedOrders.slice(0, 10).map((o) => (
                      <div key={o.id} className="flex items-center justify-between bg-[#F5F5F7] rounded-lg px-3 py-2 text-xs">
                        <span className="font-medium">#{o.code || o.orderCode || o.id.replace(/^order_/, "")}</span>
                        <span className="text-[#6E6E73]">{fmtDate(o.createdAt)}</span>
                        <span className="font-medium tabular-nums">{formatVND(o.totalAmount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <Link
                  href="/conversations"
                  className="h-9 px-4 bg-white border border-[#D2D2D7] text-[#424245] rounded-full text-[13px] font-medium flex items-center gap-1.5 hover:bg-[#F5F5F7]"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Mở hội thoại
                </Link>
                <button
                  onClick={() => openEdit(selected)}
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[13px] font-medium flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Sửa thông tin
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit modal */}
      {selected && isEditOpen && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#D2D2D7] w-full max-w-md max-h-[85vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
              <h3 className="font-medium text-sm text-[#1D1D1F]">Sửa thông tin khách hàng</h3>
              <button
                onClick={() => setIsEditOpen(false)}
                className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#515154] rounded-full hover:bg-[#F5F5F7]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Tên khách hàng *</label>
                <input required type="text" value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Số điện thoại *</label>
                <input required type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Email</label>
                <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="vd: khach@email.com" className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3]" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73] mb-1">Ngày sinh</label>
                  <input type="date" value={editDob} onChange={(e) => setEditDob(e.target.value)} className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3]" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73] mb-1">Giới tính</label>
                  <select value={editGender} onChange={(e) => setEditGender(e.target.value as "MALE" | "FEMALE" | "OTHER")} className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] bg-white">
                    <option value="FEMALE">Nữ</option>
                    <option value="MALE">Nam</option>
                    <option value="OTHER">Khác</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Địa chỉ nhận hàng</label>
                <textarea rows={2} value={editAddress} onChange={(e) => setEditAddress(e.target.value)} className="w-full p-2.5 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] resize-none" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Ghi chú</label>
                <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="w-full p-2.5 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] resize-none" />
              </div>
              <label className="flex items-center gap-2 text-[13px] text-[#424245] cursor-pointer">
                <input type="checkbox" checked={editBlacklisted} onChange={(e) => setEditBlacklisted(e.target.checked)} className="w-4 h-4 rounded" />
                Chặn khách này (không nhận đơn mới)
              </label>
              {editBlacklisted && (
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73] mb-1">Lý do chặn</label>
                  <input type="text" value={editBadReason} onChange={(e) => setEditBadReason(e.target.value)} placeholder="VD: bom hàng 2 lần..." className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3]" />
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button type="button" onClick={() => setIsEditOpen(false)} className="h-9 px-4 text-sm font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-full">
                  Hủy
                </button>
                <button type="submit" className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium rounded-full">
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
