"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { ChannelIcon } from "@/components/ChannelIcon";

interface OAuthPage {
  pageId: string;
  pageName: string;
  pageAvatar: string;
  tasks: string[];
  alreadyConnected: boolean;
}

interface ConnectedPage {
  pageId: string;
  pageName: string;
  pageAvatar?: string;
  isActive: boolean;
}

export default function FacebookOAuthConnect() {
  const [connectedPages, setConnectedPages] = useState<ConnectedPage[]>([]);
  const [pendingId, setPendingId] = useState("");
  const [pages, setPages] = useState<OAuthPage[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loadingPages, setLoadingPages] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [ads, setAds] = useState<any>(null);
  const [syncingComments, setSyncingComments] = useState(false);
  const [commentSyncMsg, setCommentSyncMsg] = useState("");

  const loadConnected = async () => {
    try {
      const res = await fetch("/api/facebook/config", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.connectedPages)) setConnectedPages(data.connectedPages);
      if (data.ads) setAds(data.ads);
    } catch {
      // The existing settings screen reports config loading separately.
    }
  };

  const loadAds = async () => {
    try {
      const res = await fetch("/api/facebook/ads-config", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (data.ads) setAds(data.ads);
    } catch {}
  };

  const syncAdComments = async () => {
    if (syncingComments) return;
    setSyncingComments(true);
    setCommentSyncMsg("");
    try {
      // Worker phase first: feed comment events Meta pushed (incl.
      // dark-post ad comments) are ingested exactly, then the
      // comments phase scans Page posts + ads_read ad posts.
      await fetch("/api/facebook/conversations?phase=worker", { method: "POST" }).catch(() => null);
      const res = await fetch("/api/facebook/conversations?phase=comments", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      const parts = [
        `Bài quảng cáo/bài ẩn: ${data.adPosts ?? 0}`,
        `bình luận mới: ${data.commentCount ?? 0}`,
        `bình luận quảng cáo mới: ${data.newAdComments ?? 0}`,
      ];
      const errs = [...(data.commentWarnings || []), ...(data.ads?.errors || [])].filter(Boolean);
      setCommentSyncMsg(
        `Đồng bộ bình luận xong. ${parts.join(" · ")}.` +
          (errs.length ? ` Lưu ý: ${errs.slice(0, 3).join(" | ")}` : "")
      );
      await loadAds();
    } catch (e: any) {
      setCommentSyncMsg(e?.message || "Không đồng bộ được bình luận quảng cáo.");
    } finally {
      setSyncingComments(false);
    }
  };

  useEffect(() => {
    loadConnected();
    loadAds();
    const params = new URLSearchParams(window.location.search);
    const pending = params.get("facebook_oauth") || "";
    const oauthError = params.get("facebook_oauth_error") || "";
    if (oauthError) setError(oauthError);
    if (!pending) return;

    setPendingId(pending);
    setLoadingPages(true);
    fetch(`/api/facebook/oauth/pages?pending=${encodeURIComponent(pending)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || "Không đọc được danh sách Page.");
        const list: OAuthPage[] = Array.isArray(data.pages) ? data.pages : [];
        setPages(list);
        setSelected(new Set(list.filter((p) => p.alreadyConnected).map((p) => p.pageId)));
      })
      .catch((e: any) => setError(e?.message || "Không đọc được danh sách Page."))
      .finally(() => setLoadingPages(false));
  }, []);

  const selectedCount = selected.size;
  const allSelected = useMemo(
    () => pages.length > 0 && pages.every((p) => selected.has(p.pageId)),
    [pages, selected]
  );

  const togglePage = (pageId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  };

  const connectSelected = async () => {
    if (!pendingId || selectedCount === 0 || connecting) return;
    setConnecting(true);
    setError("");
    setSuccess("");
    setWarnings([]);
    try {
      const res = await fetch("/api/facebook/oauth/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingId, pageIds: [...selected] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "Không kết nối được Page đã chọn.");
      setSuccess(data.message || "Đã kết nối Page bằng đăng nhập Facebook.");
      setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      if (Array.isArray(data.connectedPages)) setConnectedPages(data.connectedPages);
      if (data.ads) setAds(data.ads);
      setPages([]);
      setPendingId("");
      setSelected(new Set());
      const url = new URL(window.location.href);
      url.searchParams.delete("facebook_oauth");
      url.searchParams.delete("facebook_oauth_error");
      window.history.replaceState({}, "", url.toString());
      await loadConnected();
    } catch (e: any) {
      setError(e?.message || "Không kết nối được Page đã chọn.");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="p-4 rounded-[18px] bg-white border border-[#BFD9F5] space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center shrink-0">
              <ChannelIcon platform="FACEBOOK" className="w-5 h-5" />
            </span>
            <div>
              <p className="font-semibold text-[14px] text-[#1D1D1F]">Kết nối Facebook</p>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Đăng nhập tài khoản Facebook, cấp quyền rồi chọn Page. Không cần nhập access token.
              </p>
            </div>
          </div>
        </div>
        <a
          href="/api/facebook/oauth/start"
          className="h-10 px-4 inline-flex items-center gap-2 bg-[#1877F2] hover:bg-[#166FE5] active:scale-[0.98] text-white rounded-full text-[13px] font-semibold transition-all cursor-pointer"
        >
          <ChannelIcon platform="FACEBOOK" className="w-4 h-4" />
          Kết nối Facebook
        </a>
      </div>

      <div className="flex items-start gap-2 text-xs text-[#515154] bg-[#F5F5F7] border border-[#D2D2D7]/80 rounded-lg p-3">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <span>
          Page đang kết nối và token cũ vẫn giữ nguyên. OmniCRM chỉ cập nhật Page anh chọn sau khi Facebook cấp quyền và máy chủ kiểm chứng đúng Page.
        </span>
      </div>

      {connectedPages.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#515154]">Page đang kết nối</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {connectedPages.map((page) => (
              <div key={page.pageId} className="flex items-center gap-2.5 border border-[#D2D2D7] rounded-lg p-2.5 min-w-0">
                {page.pageAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={page.pageAvatar} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                ) : (
                  <span className="w-9 h-9 rounded-full bg-[#E8F1FC] text-[#1877F2] flex items-center justify-center shrink-0">
                    <ChannelIcon platform="FACEBOOK" className="w-4 h-4" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-[#1D1D1F] truncate">{page.pageName}</p>
                  <p className="text-[11px] text-[#6E6E73] truncate">ID {page.pageId}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Đã kết nối
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {loadingPages && (
        <div className="flex items-center gap-2 text-[13px] text-[#515154]">
          <Loader2 className="w-4 h-4 animate-spin" /> Đang lấy danh sách Page tài khoản vừa cấp quyền...
        </div>
      )}

      {pages.length > 0 && (
        <div className="border border-[#BFD9F5] bg-[#F5F9FF] rounded-[14px] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-semibold text-[#1D1D1F]">Chọn Page để kết nối</p>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Page đã kết nối được chọn sẵn để cập nhật quyền/token. Bỏ chọn Page nào thì kết nối cũ của Page đó giữ nguyên.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelected(allSelected ? new Set() : new Set(pages.map((p) => p.pageId)))}
              className="h-8 px-3 bg-white border border-[#D2D2D7] rounded-full text-xs font-medium text-[#424245] cursor-pointer"
            >
              {allSelected ? "Bỏ chọn tất cả" : "Chọn tất cả"}
            </button>
          </div>

          <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
            {pages.map((page) => (
              <label
                key={page.pageId}
                className="flex items-center gap-3 bg-white border border-[#D2D2D7] rounded-lg p-3 cursor-pointer hover:border-[#1877F2]/60"
              >
                <input
                  type="checkbox"
                  checked={selected.has(page.pageId)}
                  onChange={() => togglePage(page.pageId)}
                  className="w-4 h-4 accent-[#1877F2] shrink-0"
                />
                {page.pageAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={page.pageAvatar} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
                ) : (
                  <span className="w-10 h-10 rounded-full bg-[#E8F1FC] text-[#1877F2] flex items-center justify-center shrink-0">
                    <ChannelIcon platform="FACEBOOK" className="w-5 h-5" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-[#1D1D1F] truncate">{page.pageName}</span>
                  <span className="block text-[11px] text-[#6E6E73] truncate">
                    ID {page.pageId}
                    {page.tasks.length ? ` · ${page.tasks.join(", ")}` : ""}
                  </span>
                </span>
                {page.alreadyConnected && (
                  <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5 shrink-0">
                    Đang kết nối
                  </span>
                )}
              </label>
            ))}
          </div>

          <button
            type="button"
            disabled={selectedCount === 0 || connecting}
            onClick={connectSelected}
            className="h-10 px-4 inline-flex items-center gap-2 bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white rounded-full text-[13px] font-semibold cursor-pointer"
          >
            {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {connecting ? "Đang kết nối..." : `Kết nối ${selectedCount} Page đã chọn`}
          </button>
        </div>
      )}

      <div className="border border-[#D2D2D7] bg-[#F5F5F7] rounded-[14px] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[#1D1D1F]">Bình luận quảng cáo</p>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              {ads?.configured
                ? `Đã có quyền ads_read · ${ads.accounts?.length || 0} tài khoản quảng cáo${ads.accounts?.length ? `: ${ads.accounts.map((a: any) => a.name || a.id).join(", ")}` : ""}. Bình luận bài quảng cáo (kể cả bài ẩn) vào Hộp thư, có số điện thoại sẽ tự tạo đơn chờ xử lý.`
                : "Chưa có quyền ads_read. Bấm Kết nối Facebook và cấp quyền quảng cáo để app tìm bài quảng cáo/bài ẩn rồi đọc bình luận bằng token Page."}
            </p>
            {ads?.lastSync && (
              <p className="text-[11px] text-[#6E6E73] mt-1">
                Đồng bộ gần nhất: {ads.lastSync.at ? new Date(ads.lastSync.at).toLocaleString("vi-VN") : "—"} · bài quảng cáo {ads.lastSync.adPosts ?? 0} · bình luận mới {ads.lastSync.newComments ?? 0}
                {ads.lastSync.errors?.length ? ` · lỗi: ${ads.lastSync.errors.slice(0, 2).join(" | ")}` : ""}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={syncingComments}
            onClick={syncAdComments}
            className="h-9 px-3.5 inline-flex items-center gap-2 bg-white border border-[#D2D2D7] hover:border-[#1877F2]/60 disabled:opacity-50 rounded-full text-[13px] font-medium text-[#1D1D1F] cursor-pointer shrink-0"
          >
            {syncingComments ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {syncingComments ? "Đang đồng bộ..." : "Đồng bộ bình luận quảng cáo"}
          </button>
        </div>
        {commentSyncMsg && <p className="text-xs text-[#424245]">{commentSyncMsg}</p>}
      </div>

      {error && (
        <p className="text-[13px] text-[#B91C1C] bg-[#FFF1F0] border border-[#F3C2C2] rounded-lg p-3">{error}</p>
      )}
      {success && (
        <p className="text-[13px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">{success}</p>
      )}
      {warnings.map((warning) => (
        <p key={warning} className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">{warning}</p>
      ))}
    </div>
  );
}
