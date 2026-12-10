"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Loader2,
  Megaphone,
  Play,
  RefreshCw,
  Search,
  Send,
  Square,
  X,
} from "lucide-react";

type CandidateStatus = "ELIGIBLE_24H" | "OUTSIDE_24H" | "COOLDOWN" | "EXCLUDED";

interface Candidate {
  conversationId: string;
  customerId: string;
  customerName: string;
  pageId: string;
  pageName: string;
  quoteAt: string;
  quoteEvidence: string[];
  readAfterQuote: boolean | null;
  lastCustomerAt: string | null;
  status: CandidateStatus;
  reason: string;
  eligibleNow: boolean;
  cooldownUntil: string | null;
}

interface Campaign {
  id: string;
  message: string;
  status: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  unknownCount: number;
  cooldownOverride: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  recipients?: Array<{
    id: string;
    customerName: string;
    pageName: string;
    status: string;
    quoteAt: string;
    lastCustomerAt: string | null;
    attempts: number;
    errorMessage: string | null;
    sentAt: string | null;
  }>;
}

interface PreviewData {
  generatedAt: string;
  pages: Array<{ pageId: string; pageName: string }>;
  summary: {
    totalQuoteConversations: number;
    totalCustomers: number;
    eligible24h: number;
    outside24h: number;
    cooldown: number;
    excluded: number;
    scannedTruncated: boolean;
  };
  excludedReasonCounts: Record<string, number>;
  candidates: Candidate[];
  pagination?: { total: number; limit: number; offset: number; hasMore: boolean };
  campaigns: Campaign[];
  metaNotice: string;
  criteria: string;
}

const DEFAULT_MESSAGE =
  "Dạ em chào anh/chị, hôm trước nhà mình có xem thông tin sản phẩm bên em. Anh/chị cần em tư vấn thêm món nào thì nhắn em nhé ạ.";

const STATUS_LABEL: Record<CandidateStatus, string> = {
  ELIGIBLE_24H: "Gửi được trong 24 giờ",
  OUTSIDE_24H: "Ngoài 24 giờ",
  COOLDOWN: "Đang chờ 30 ngày",
  EXCLUDED: "Đã loại",
};

const STATUS_CLASS: Record<CandidateStatus, string> = {
  ELIGIBLE_24H: "bg-emerald-50 text-emerald-700 border-emerald-200",
  OUTSIDE_24H: "bg-amber-50 text-amber-700 border-amber-200",
  COOLDOWN: "bg-blue-50 text-blue-700 border-blue-200",
  EXCLUDED: "bg-[#F5F5F7] text-[#6E6E73] border-[#D2D2D7]",
};

const CAMPAIGN_STATUS_LABEL: Record<string, string> = {
  QUEUED: "Đang chờ gửi",
  RUNNING: "Đang gửi",
  STOPPED: "Đã dừng",
  COMPLETED: "Đã xử lý xong",
  FAILED: "Lỗi",
  SENT: "Đã gửi",
  SKIPPED: "Đã bỏ qua",
  UNKNOWN: "Không rõ kết quả",
  SENDING: "Đang gửi",
};

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function QuoteFollowUpPage() {
  const [data, setData] = useState<PreviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pageId, setPageId] = useState("");
  const [preset, setPreset] = useState<"ALL" | "7" | "30" | "90" | "CUSTOM">("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | CandidateStatus>("ALL");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [cooldownOverride, setCooldownOverride] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Campaign | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(200);
  const stopProcessingRef = useRef(false);

  const filterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (pageId) params.set("pageId", pageId);
    if (preset === "CUSTOM") {
      if (fromDate) params.set("from", new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) params.set("to", new Date(`${toDate}T23:59:59`).toISOString());
    } else if (preset !== "ALL") {
      const days = Number(preset);
      params.set("from", new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString());
    }
    return params;
  }, [fromDate, pageId, preset, toDate]);

  // Server-side paging/filtering: one page of 200 candidates at a time,
  // status + search are applied by the API, not over a full download.
  const load = useCallback(
    async (append = false, offset = 0) => {
      setLoading(true);
      setError("");
      try {
        const params = filterParams();
        params.set("limit", "200");
        params.set("offset", String(offset));
        if (statusFilter !== "ALL") params.set("status", statusFilter);
        if (search.trim()) params.set("q", search.trim());
        const res = await fetch(`/api/facebook/quote-follow-up?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.error || "Không tải được danh sách.");
        setData((previous) => {
          if (!append || !previous) return json;
          const seen = new Set(previous.candidates.map((c) => c.conversationId));
          return {
            ...json,
            candidates: [
              ...previous.candidates,
              ...(json.candidates as Candidate[]).filter(
                (c) => !seen.has(c.conversationId)
              ),
            ],
          };
        });
        if (!append) {
          setSelected((previous) => {
            const available = new Set(
              (json.candidates as Candidate[])
                .filter((c) => c.status === "ELIGIBLE_24H" || c.status === "COOLDOWN")
                .map((c) => c.conversationId)
            );
            return new Set([...previous].filter((id) => available.has(id)));
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không tải được danh sách.");
      } finally {
        setLoading(false);
      }
    },
    [filterParams, statusFilter, search]
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(), search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  useEffect(() => {
    setVisibleLimit(200);
  }, [pageId, preset, fromDate, toDate, statusFilter, search]);

  const visibleCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.candidates || []).filter((candidate) => {
      if (statusFilter !== "ALL" && candidate.status !== statusFilter) return false;
      if (!q) return true;
      return (
        candidate.customerName.toLowerCase().includes(q) ||
        candidate.pageName.toLowerCase().includes(q) ||
        candidate.reason.toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  const selectedCandidates = useMemo(
    () => (data?.candidates || []).filter((c) => selected.has(c.conversationId)),
    [data, selected]
  );
  const selectedCooldown = selectedCandidates.filter((c) => c.status === "COOLDOWN").length;
  const selectableVisible = visibleCandidates.filter(
    (c) => c.status === "ELIGIBLE_24H" || c.status === "COOLDOWN"
  );
  const allVisibleSelected =
    selectableVisible.length > 0 &&
    selectableVisible.every((c) => selected.has(c.conversationId));

  const toggleCandidate = (candidate: Candidate) => {
    if (candidate.status !== "ELIGIBLE_24H" && candidate.status !== "COOLDOWN") return;
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(candidate.conversationId)) next.delete(candidate.conversationId);
      else next.add(candidate.conversationId);
      return next;
    });
  };

  const toggleVisible = () => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (allVisibleSelected) {
        selectableVisible.forEach((c) => next.delete(c.conversationId));
      } else {
        selectableVisible.forEach((c) => next.add(c.conversationId));
      }
      return next;
    });
  };

  const updateCampaignInList = (campaign: Campaign) => {
    setData((previous) =>
      previous
        ? {
            ...previous,
            campaigns: [
              campaign,
              ...previous.campaigns.filter((item) => item.id !== campaign.id),
            ],
          }
        : previous
    );
  };

  const processCampaign = async (campaignId: string) => {
    stopProcessingRef.current = false;
    setProcessingId(campaignId);
    let unchangedRounds = 0;
    let lastProcessed = -1;
    try {
      while (!stopProcessingRef.current) {
        const res = await fetch(
          `/api/facebook/quote-follow-up/campaigns/${campaignId}/process`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ batchSize: 5 }),
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.error || "Không xử lý được hàng đợi.");
        const campaign = json.campaign as Campaign;
        updateCampaignInList(campaign);
        if (campaign.status !== "QUEUED" && campaign.status !== "RUNNING") break;
        const processed =
          campaign.sentCount + campaign.failedCount + campaign.skippedCount + campaign.unknownCount;
        unchangedRounds = processed === lastProcessed ? unchangedRounds + 1 : 0;
        lastProcessed = processed;
        if (unchangedRounds >= 3) break;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không xử lý được hàng đợi.");
    } finally {
      setProcessingId(null);
      void load();
    }
  };

  const createAndSend = async () => {
    if (!confirmed || selectedCandidates.length === 0) return;
    if (selectedCooldown > 0 && !cooldownOverride) {
      setError("Có khách đang trong thời gian chờ 30 ngày. Hãy tick xác nhận gửi lại riêng hoặc bỏ chọn nhóm này.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const params = filterParams();
      const res = await fetch("/api/facebook/quote-follow-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          conversationIds: selectedCandidates.map((c) => c.conversationId),
          confirmRecipientCount: selectedCandidates.length,
          cooldownOverride,
          pageId: params.get("pageId") || "",
          from: params.get("from") || "",
          to: params.get("to") || "",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || "Không tạo được chiến dịch.");
      const campaign = json.campaign as Campaign;
      updateCampaignInList(campaign);
      setConfirmOpen(false);
      setConfirmed(false);
      setSelected(new Set());
      await processCampaign(campaign.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tạo được chiến dịch.");
    } finally {
      setCreating(false);
    }
  };

  const campaignAction = async (campaign: Campaign, action: "stop" | "resume") => {
    if (action === "stop") stopProcessingRef.current = true;
    const res = await fetch(
      `/api/facebook/quote-follow-up/campaigns/${campaign.id}/${action}`,
      { method: "POST" }
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.success) {
      updateCampaignInList(json.campaign);
      if (action === "resume") await processCampaign(campaign.id);
      else void load();
    } else {
      setError(json.error || "Không thực hiện được thao tác.");
    }
  };

  const openDetail = async (campaignId: string) => {
    const res = await fetch(`/api/facebook/quote-follow-up/campaigns/${campaignId}`, {
      cache: "no-store",
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.success) setDetail(json.campaign);
    else setError(json.error || "Không tải được nhật ký chiến dịch.");
  };

  return (
    <main className="mx-auto w-full max-w-[1440px] px-3 py-4 sm:px-5 sm:py-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[20px] font-semibold text-[#1D1D1F]">
            <Megaphone className="h-5 w-5 text-[#0071E3]" />
            Chăm sóc khách đã nhận báo giá
          </h1>
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-[#6E6E73]">
            Xem trước danh sách, chọn khách và xác nhận số người nhận trước khi gửi. Hệ thống không tự gửi hàng loạt khi mở trang.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D2D2D7] bg-white px-3.5 text-[13px] font-medium text-[#1D1D1F] cursor-pointer hover:bg-[#F5F5F7]"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Tải lại
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700" role="alert">
          {error}
        </div>
      )}

      <section className="mb-4 rounded-[18px] border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-900">
        <div className="flex gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p>{data?.metaNotice || "Chỉ gửi tin thường trong cửa sổ 24 giờ của Meta."}</p>
            <p className="mt-1 text-amber-800">{data?.criteria}</p>
            <p className="mt-1 text-amber-800">
              Dấu “đã đọc” chỉ hiện khi Meta có gửi tín hiệu đọc; không có dấu này không đồng nghĩa khách chưa xem báo giá.
            </p>
          </div>
        </div>
      </section>

      <section className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
        {[
          ["Khách có báo giá", data?.summary.totalCustomers ?? "—"],
          ["Gửi được trong 24 giờ", data?.summary.eligible24h ?? "—"],
          ["Ngoài 24 giờ", data?.summary.outside24h ?? "—"],
          ["Đang chờ 30 ngày", data?.summary.cooldown ?? "—"],
          ["Đã loại", data?.summary.excluded ?? "—"],
        ].map(([label, value]) => (
          <div key={label} className="rounded-[18px] border border-[#D2D2D7] bg-[#F5F5F7] px-4 py-3">
            <div className="text-[12px] text-[#6E6E73]">{label}</div>
            <div className="mt-1 text-[20px] font-semibold tabular-nums text-[#1D1D1F]">{value}</div>
          </div>
        ))}
      </section>
      {data?.summary.scannedTruncated && (
        <p className="mb-4 text-[12px] text-amber-700">
          Danh sách có thể chưa đủ: số tin Trang gửi có dấu hiệu báo giá vượt giới hạn quét một lần (50.000 tin). Hãy lọc theo khoảng thời gian ngắn hơn để đủ danh sách.
        </p>
      )}

      <section className="mb-4 rounded-[18px] border border-[#D2D2D7] bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[180px] flex-1 sm:flex-none">
            <span className="mb-1 block text-[12px] text-[#6E6E73]">Trang</span>
            <select
              value={pageId}
              onChange={(event) => setPageId(event.target.value)}
              className="h-9 w-full rounded-full border border-[#D2D2D7] bg-white px-3 text-[13px] outline-none focus:border-[#0071E3]"
            >
              <option value="">Tất cả Trang</option>
              {(data?.pages || []).map((page) => (
                <option key={page.pageId} value={page.pageId}>{page.pageName}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-[12px] text-[#6E6E73]">Báo giá gần nhất</span>
            <select
              value={preset}
              onChange={(event) => setPreset(event.target.value as typeof preset)}
              className="h-9 rounded-full border border-[#D2D2D7] bg-white px-3 text-[13px] outline-none focus:border-[#0071E3]"
            >
              <option value="ALL">Toàn bộ lịch sử</option>
              <option value="7">7 ngày</option>
              <option value="30">30 ngày</option>
              <option value="90">90 ngày</option>
              <option value="CUSTOM">Tùy chọn</option>
            </select>
          </label>
          {preset === "CUSTOM" && (
            <>
              <label>
                <span className="mb-1 block text-[12px] text-[#6E6E73]">Từ ngày</span>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-9 rounded-full border border-[#D2D2D7] px-3 text-[13px]" />
              </label>
              <label>
                <span className="mb-1 block text-[12px] text-[#6E6E73]">Đến ngày</span>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-9 rounded-full border border-[#D2D2D7] px-3 text-[13px]" />
              </label>
            </>
          )}
          <label>
            <span className="mb-1 block text-[12px] text-[#6E6E73]">Trạng thái</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
              className="h-9 rounded-full border border-[#D2D2D7] bg-white px-3 text-[13px] outline-none focus:border-[#0071E3]"
            >
              <option value="ALL">Tất cả</option>
              <option value="ELIGIBLE_24H">Gửi được trong 24 giờ</option>
              <option value="OUTSIDE_24H">Ngoài 24 giờ</option>
              <option value="COOLDOWN">Đang chờ 30 ngày</option>
              <option value="EXCLUDED">Đã loại</option>
            </select>
          </label>
          <label className="relative min-w-[220px] flex-1">
            <span className="mb-1 block text-[12px] text-[#6E6E73]">Tìm khách/lý do</span>
            <Search className="pointer-events-none absolute bottom-2.5 left-3 h-4 w-4 text-[#86868B]" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Nhập tên khách…"
              className="h-9 w-full rounded-full border border-[#D2D2D7] pl-9 pr-3 text-[13px] outline-none focus:border-[#0071E3]"
            />
          </label>
        </div>

        <div className="mt-4 overflow-x-auto rounded-[14px] border border-[#D2D2D7]">
          <table className="w-full min-w-[1080px] border-collapse text-left text-[13px]">
            <thead className="bg-[#F5F5F7] text-[12px] text-[#6E6E73]">
              <tr>
                <th className="w-11 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả khách gửi được đang hiện"
                    checked={allVisibleSelected}
                    onChange={toggleVisible}
                    className="h-4 w-4 accent-[#0071E3]"
                  />
                </th>
                <th className="px-3 py-2.5 font-medium">Khách / Trang</th>
                <th className="px-3 py-2.5 font-medium">Báo giá gần nhất</th>
                <th className="px-3 py-2.5 font-medium">Dấu đã đọc</th>
                <th className="px-3 py-2.5 font-medium">Tin khách cuối</th>
                <th className="px-3 py-2.5 font-medium">Trạng thái</th>
                <th className="px-3 py-2.5 font-medium">Lý do</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-[#6E6E73]"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Đang phân nhóm…</td></tr>
              ) : visibleCandidates.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-[#6E6E73]">Không có khách khớp bộ lọc.</td></tr>
              ) : visibleCandidates.slice(0, visibleLimit).map((candidate) => {
                const selectable = candidate.status === "ELIGIBLE_24H" || candidate.status === "COOLDOWN";
                return (
                  <tr key={candidate.conversationId} className="border-t border-[#E8E8ED] align-top hover:bg-[#F5F5F7]/70">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${candidate.customerName}`}
                        checked={selected.has(candidate.conversationId)}
                        disabled={!selectable}
                        onChange={() => toggleCandidate(candidate)}
                        className="h-4 w-4 accent-[#0071E3] disabled:opacity-30"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-[#1D1D1F]">{candidate.customerName}</div>
                      <div className="text-[12px] text-[#6E6E73]">{candidate.pageName}</div>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      <div>{formatDateTime(candidate.quoteAt)}</div>
                      <div className="mt-0.5 text-[12px] text-[#6E6E73]">{candidate.quoteEvidence.join(" · ")}</div>
                    </td>
                    <td className="px-3 py-3 text-[#515154]">
                      {candidate.readAfterQuote === true ? "Đã có dấu đọc sau báo giá" : candidate.readAfterQuote === false ? "Dấu đọc chưa tới báo giá" : "Meta chưa gửi dấu đọc"}
                    </td>
                    <td className="px-3 py-3 tabular-nums">{formatDateTime(candidate.lastCustomerAt)}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-medium ${STATUS_CLASS[candidate.status]}`}>
                        {STATUS_LABEL[candidate.status]}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-[#515154]">
                      {candidate.reason}
                      {candidate.cooldownUntil && <div className="text-[12px] text-[#6E6E73]">Chờ đến {formatDateTime(candidate.cooldownUntil)}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data?.pagination?.hasMore && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6E6E73]">
            <span>
              Đã tải {data.candidates.length}/{data.pagination.total} khách khớp bộ lọc từ máy chủ.
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load(true, data.candidates.length)}
              className="h-8 rounded-full border border-[#D2D2D7] px-3.5 text-[13px] font-medium text-[#1D1D1F] cursor-pointer hover:bg-[#F5F5F7] disabled:opacity-50"
            >
              Tải thêm 200
            </button>
          </div>
        )}
        {visibleCandidates.length > visibleLimit && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6E6E73]">
            <span>Đang hiện {visibleLimit}/{visibleCandidates.length} khách khớp bộ lọc.</span>
            <button type="button" onClick={() => setVisibleLimit((value) => value + 200)} className="h-8 rounded-full border border-[#D2D2D7] px-3.5 text-[13px] font-medium text-[#1D1D1F] cursor-pointer hover:bg-[#F5F5F7]">Hiện thêm 200</button>
          </div>
        )}
        {data && Object.keys(data.excludedReasonCounts).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5 text-[12px] text-[#6E6E73]">
            <span className="font-medium text-[#515154]">Lý do loại:</span>
            {Object.entries(data.excludedReasonCounts).map(([reason, count]) => (
              <span key={reason} className="rounded-full bg-[#F5F5F7] px-2.5 py-1">{reason}: {count}</span>
            ))}
          </div>
        )}
      </section>

      <section className="mb-4 grid gap-4 rounded-[18px] border border-[#D2D2D7] bg-white p-3 sm:p-4 lg:grid-cols-[1fr_360px]">
        <div>
          <h2 className="text-[15px] font-semibold text-[#1D1D1F]">Nội dung gửi</h2>
          <p className="mt-1 text-[12px] text-[#6E6E73]">Mẫu mặc định không chứa giá. Anh tự sửa nội dung trước khi xác nhận.</p>
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value.slice(0, 1000))}
            rows={5}
            className="mt-3 w-full resize-y rounded-[14px] border border-[#D2D2D7] p-3 text-[14px] leading-relaxed outline-none focus:border-[#0071E3]"
          />
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6E6E73]">
            <span>{message.length}/1.000 ký tự</span>
            <span>Đã chọn <strong className="text-[#1D1D1F]">{selectedCandidates.length}</strong> khách{selectedCooldown > 0 ? `, trong đó ${selectedCooldown} khách đang chờ 30 ngày` : ""}</span>
          </div>
          {selectedCooldown > 0 && (
            <label className="mt-3 flex items-start gap-2 rounded-[14px] border border-blue-200 bg-blue-50 px-3 py-2.5 text-[13px] text-blue-900">
              <input type="checkbox" checked={cooldownOverride} onChange={(e) => setCooldownOverride(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0071E3]" />
              <span>Tôi xác nhận riêng việc gửi lại cho {selectedCooldown} khách chưa đủ 30 ngày kể từ lần chăm sóc trước.</span>
            </label>
          )}
          <button
            type="button"
            disabled={selectedCandidates.length === 0 || !message.trim() || creating || Boolean(processingId)}
            onClick={() => { setConfirmed(false); setConfirmOpen(true); }}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[#0071E3] px-5 text-[14px] font-medium text-white cursor-pointer hover:bg-[#0077ED] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            Xem xác nhận gửi cho {selectedCandidates.length} khách
          </button>
        </div>
        <div className="rounded-[18px] bg-[#F5F5F7] p-4">
          <div className="mb-3 text-[12px] font-medium uppercase tracking-wide text-[#6E6E73]">Xem trước</div>
          <div className="ml-auto max-w-[300px] whitespace-pre-wrap break-words rounded-[20px] rounded-br-md bg-[#0071E3] px-3.5 py-2.5 text-[14px] leading-relaxed text-white">
            {message.trim() || "Nội dung đang trống"}
          </div>
          <p className="mt-4 flex gap-1.5 text-[12px] leading-relaxed text-[#6E6E73]">
            <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Hàng đợi gửi từng khách, cách nhau khoảng 1,2 giây. Kết quả không rõ sẽ không tự gửi lại.
          </p>
        </div>
      </section>

      <section className="rounded-[18px] border border-[#D2D2D7] bg-white p-3 sm:p-4">
        <h2 className="text-[15px] font-semibold text-[#1D1D1F]">Lịch sử chiến dịch</h2>
        {(data?.campaigns || []).length === 0 ? (
          <p className="mt-3 text-[13px] text-[#6E6E73]">Chưa có chiến dịch nào.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {data!.campaigns.map((campaign) => (
              <div key={campaign.id} className="flex flex-wrap items-center gap-3 rounded-[14px] border border-[#E8E8ED] px-3 py-3">
                <div className="min-w-[220px] flex-1">
                  <div className="text-[13px] font-medium text-[#1D1D1F]">
                    {formatDateTime(campaign.createdAt)} · {CAMPAIGN_STATUS_LABEL[campaign.status] || campaign.status}
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-[12px] text-[#6E6E73]">{campaign.message}</div>
                  <div className="mt-1 text-[12px] tabular-nums text-[#515154]">
                    Tổng {campaign.totalRecipients} · Đã gửi {campaign.sentCount} · Lỗi {campaign.failedCount} · Bỏ qua/dừng {campaign.skippedCount} · Không rõ {campaign.unknownCount}
                  </div>
                </div>
                <button type="button" onClick={() => void openDetail(campaign.id)} className="h-9 rounded-full border border-[#D2D2D7] px-3.5 text-[13px] font-medium cursor-pointer hover:bg-[#F5F5F7]">Nhật ký</button>
                {(campaign.status === "QUEUED" || campaign.status === "RUNNING") && (
                  <>
                    <button type="button" disabled={processingId === campaign.id} onClick={() => void processCampaign(campaign.id)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 text-[13px] font-medium text-white cursor-pointer disabled:opacity-40">
                      {processingId === campaign.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                      {processingId === campaign.id ? "Đang gửi" : "Tiếp tục gửi"}
                    </button>
                    <button type="button" onClick={() => void campaignAction(campaign, "stop")} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-rose-200 px-3.5 text-[13px] font-medium text-rose-700 cursor-pointer hover:bg-rose-50">
                      <Square className="h-3.5 w-3.5" /> Dừng
                    </button>
                  </>
                )}
                {campaign.status === "STOPPED" && campaign.skippedCount > 0 && (
                  <button type="button" disabled={Boolean(processingId)} onClick={() => void campaignAction(campaign, "resume")} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D2D2D7] px-3.5 text-[13px] font-medium cursor-pointer hover:bg-[#F5F5F7] disabled:opacity-40">
                    <Play className="h-4 w-4" /> Gửi tiếp phần đã dừng
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-3 sm:items-center" role="dialog" aria-modal="true">
          <div className="max-h-[92dvh] w-full max-w-[560px] overflow-y-auto rounded-[18px] bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Xác nhận gửi tin</h2>
              <button type="button" aria-label="Đóng" onClick={() => setConfirmOpen(false)} className="rounded-full p-1.5 text-[#6E6E73] cursor-pointer hover:bg-[#F5F5F7]"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 rounded-[14px] bg-[#F5F5F7] px-4 py-3 text-[13px] leading-relaxed text-[#515154]">
              <p>Số người nhận: <strong className="text-[#1D1D1F]">{selectedCandidates.length} khách</strong></p>
              <p>Ngoài 24 giờ trong toàn bộ danh sách hiện tại: <strong className="text-[#1D1D1F]">{data?.summary.outside24h ?? 0} khách</strong> — nhóm này không được gửi tin thường.</p>
              {selectedCooldown > 0 && <p>Trong lựa chọn có <strong className="text-[#1D1D1F]">{selectedCooldown} khách</strong> đang chờ 30 ngày.</p>}
            </div>
            <div className="mt-4 whitespace-pre-wrap break-words rounded-[18px] border border-[#D2D2D7] px-4 py-3 text-[14px] leading-relaxed">{message.trim()}</div>
            <label className="mt-4 flex items-start gap-2 text-[13px] leading-relaxed text-[#1D1D1F]">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0071E3]" />
              <span>Tôi xác nhận gửi nội dung trên cho đúng {selectedCandidates.length} khách đã chọn. Tôi hiểu Meta vẫn có thể chặn từng khách nếu ứng dụng/quyền gửi chưa đủ điều kiện.</span>
            </label>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className="h-10 rounded-full border border-[#D2D2D7] px-5 text-[14px] font-medium cursor-pointer hover:bg-[#F5F5F7]">Hủy</button>
              <button type="button" disabled={!confirmed || creating} onClick={() => void createAndSend()} className="inline-flex h-10 items-center gap-2 rounded-full bg-[#0071E3] px-5 text-[14px] font-medium text-white cursor-pointer hover:bg-[#0077ED] disabled:opacity-40">
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Gửi cho {selectedCandidates.length} khách
              </button>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-3 sm:items-center" role="dialog" aria-modal="true">
          <div className="max-h-[92dvh] w-full max-w-[760px] overflow-y-auto rounded-[18px] bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Nhật ký chiến dịch</h2>
                <p className="mt-1 text-[12px] text-[#6E6E73]">{formatDateTime(detail.createdAt)} · {CAMPAIGN_STATUS_LABEL[detail.status] || detail.status}</p>
              </div>
              <button type="button" aria-label="Đóng" onClick={() => setDetail(null)} className="rounded-full p-1.5 text-[#6E6E73] cursor-pointer hover:bg-[#F5F5F7]"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 space-y-2">
              {(detail.recipients || []).map((recipient) => (
                <div key={recipient.id} className="flex flex-wrap items-start justify-between gap-2 rounded-[14px] border border-[#E8E8ED] px-3 py-2.5 text-[13px]">
                  <div>
                    <div className="font-medium text-[#1D1D1F]">{recipient.customerName}</div>
                    <div className="text-[12px] text-[#6E6E73]">{recipient.pageName} · Báo giá {formatDateTime(recipient.quoteAt)}</div>
                    {recipient.errorMessage && <div className="mt-1 text-[12px] text-rose-700">{recipient.errorMessage}</div>}
                  </div>
                  <span className="rounded-full bg-[#F5F5F7] px-2.5 py-1 text-[12px] font-medium text-[#515154]">
                    {CAMPAIGN_STATUS_LABEL[recipient.status] || recipient.status}
                    {recipient.sentAt ? ` · ${formatDateTime(recipient.sentAt)}` : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
