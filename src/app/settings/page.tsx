"use client";

import React, { useState, useEffect } from "react";
import {
  Settings,
  Layers,
  Users2,
  Tag as TagIcon,
  ShieldCheck,
  Truck,
  Check,
  Plus,
  Radio,
  ExternalLink,
  Save,
  CheckCircle2,
  SlidersHorizontal,
  KeyRound,
  Copy,
  RefreshCw,
  Sparkles,
  AlertCircle,
  HelpCircle,
  Globe,
  Lock,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useCrmStore } from "@/stores/useCrmStore";
import { ConnectChannelModal } from "@/components/modals/ConnectChannelModal";
import { CarrierConfigModal } from "@/components/modals/CarrierConfigModal";
import { CarrierProvider } from "@/types";

export default function SettingsPage() {
  const { channels, tags } = useCrmStore();
  const [activeTab, setActiveTab] = useState<
    "META_DIRECT" | "PANCAKE_API" | "CHANNELS" | "ROUTING" | "TAGS" | "RBAC" | "CARRIERS"
  >("META_DIRECT");
  const [saveSuccessMsg, setSaveSuccessMsg] = useState(false);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [isCarrierModalOpen, setIsCarrierModalOpen] = useState(false);
  const [selectedCarrierToConfig, setSelectedCarrierToConfig] = useState<CarrierProvider>("GHN");
  const [copiedFbWebhook, setCopiedFbWebhook] = useState(false);

  // Meta Direct Token & Multi-Page State
  const [fbPageToken, setFbPageToken] = useState("");
  const [isTestingFb, setIsTestingFb] = useState(false);
  const [connectedPages, setConnectedPages] = useState<any[]>([]);
  const [fbConnectSuccess, setFbConnectSuccess] = useState<{
    id: string;
    name: string;
    avatar: string;
    webhookSubscribed?: boolean;
    subscribeNotice?: string;
  } | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);

  // Dynamic Webhook URL & Custom Verify Token State
  const [customVerifyToken, setCustomVerifyToken] = useState("omnicrm_fb_webhook_2026");
  const [publicDomain, setPublicDomain] = useState("");
  const [savedWebhookSuccess, setSavedWebhookSuccess] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  const fetchConfig = () => {
    fetch("/api/facebook/config")
      .then((res) => res.json())
      .then((data) => {
        if (data.verifyToken) setCustomVerifyToken(data.verifyToken);
        if (data.publicDomain) setPublicDomain(data.publicDomain);
        if (data.pageAccessToken) setFbPageToken(data.pageAccessToken);
        if (data.connectedPages) setConnectedPages(data.connectedPages);
        if (data.pageId) {
          setFbConnectSuccess({
            id: data.pageId,
            name: data.pageName || "Fanpage Facebook",
            avatar: data.pageAvatar || "",
            webhookSubscribed: true,
          });
        }
      })
      .catch((err) => console.log("Lỗi tải cấu hình:", err));
  };

  useEffect(() => {
    setIsMounted(true);
    fetchConfig();
  }, []);

  const computedWebhookUrl = isMounted
    ? publicDomain.trim()
      ? `${publicDomain.trim().replace(/\/$/, "")}/api/webhooks/facebook`
      : `${window.location.origin}/api/webhooks/facebook`
    : "http://localhost:3000/api/webhooks/facebook";

  const handleSaveWebhookConfig = async () => {
    try {
      const res = await fetch("/api/facebook/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verifyToken: customVerifyToken,
          publicDomain: publicDomain,
          pageAccessToken: fbPageToken.trim(),
          pageId: fbConnectSuccess?.id,
          pageName: fbConnectSuccess?.name,
          pageAvatar: fbConnectSuccess?.avatar,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSavedWebhookSuccess(true);
        setTimeout(() => setSavedWebhookSuccess(false), 3000);
      }
    } catch (e) {
      alert("Lỗi lưu cấu hình Webhook");
    }
  };

  // Pancake API Settings State
  const [pancakeConfig, setPancakeConfig] = useState({
    pageAccessToken: "EAAK...pancake_page_token_example",
    posShopId: "109823",
    posApiKey: "pos_api_key_88492019482710",
    crmWorkspaceId: "ws_pancake_crm_44910",
    crmApiKey: "crm_api_secret_771928401",
  });

  // RBAC Matrix Mock
  const [rbacMatrix, setRbacMatrix] = useState({
    view_conversations: { Admin: true, Marketing: true, Sale: true, Kho: false, KeToan: false },
    reply_messages: { Admin: true, Marketing: true, Sale: true, Kho: false, KeToan: false },
    create_orders: { Admin: true, Marketing: false, Sale: true, Kho: true, KeToan: false },
    edit_orders: { Admin: true, Marketing: false, Sale: true, Kho: true, KeToan: false },
    view_cost_price: { Admin: true, Marketing: false, Sale: false, Kho: false, KeToan: true },
    manage_inventory: { Admin: true, Marketing: false, Sale: false, Kho: true, KeToan: false },
    push_to_carrier: { Admin: true, Marketing: false, Sale: true, Kho: true, KeToan: false },
    view_ads_metrics: { Admin: true, Marketing: true, Sale: false, Kho: false, KeToan: false },
  });

  const toggleRbac = (permission: keyof typeof rbacMatrix, role: string) => {
    setRbacMatrix((prev) => ({
      ...prev,
      [permission]: {
        ...prev[permission],
        [role]: !prev[permission][role as keyof (typeof prev)[typeof permission]],
      },
    }));
  };

  const handleSave = async () => {
    await handleSaveWebhookConfig();
    setSaveSuccessMsg(true);
    setTimeout(() => setSaveSuccessMsg(false), 3000);
  };

  const openCarrierConfig = (code: CarrierProvider) => {
    setSelectedCarrierToConfig(code);
    setIsCarrierModalOpen(true);
  };

  const handleCopyFbWebhook = () => {
    navigator.clipboard.writeText(computedWebhookUrl);
    setCopiedFbWebhook(true);
    setTimeout(() => setCopiedFbWebhook(false), 2000);
  };

  const handleRemovePage = async (pageId: string) => {
    if (!confirm("Bạn có chắc chắn muốn ngắt kết nối Fanpage này?")) return;
    try {
      const res = await fetch("/api/facebook/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REMOVE_PAGE", pageId }),
      });
      const data = await res.json();
      if (data.success && data.connectedPages) {
        setConnectedPages(data.connectedPages);
      }
    } catch (e) {
      alert("Lỗi khi xóa trang");
    }
  };

  const handleTestMetaDirect = async () => {
    if (!fbPageToken.trim()) {
      setFbError("Vui lòng dán Page Access Token của bạn vào ô bên dưới!");
      return;
    }

    setIsTestingFb(true);
    setFbError(null);
    setFbConnectSuccess(null);

    try {
      const res = await fetch("/api/facebook/test-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageAccessToken: fbPageToken.trim() }),
      });
      const data = await res.json();

      if (data.success && data.page) {
        setFbConnectSuccess({
          ...data.page,
          webhookSubscribed: data.webhookSubscribed,
          subscribeNotice: data.subscribeNotice,
        });
        fetchConfig();
      } else {
        setFbError(data.error || "Token không hợp lệ hoặc không có quyền truy cập Fanpage.");
      }
    } catch (e: any) {
      setFbError("Không thể kết nối đến máy chủ. Hãy thử lại!");
    } finally {
      setIsTestingFb(false);
    }
  };

  return (
    <>
      <div className="min-h-[calc(100vh-56px)] bg-zinc-50/50 p-6 space-y-6 max-w-7xl mx-auto">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight bg-linear-to-r from-zinc-950 to-zinc-600 bg-clip-text text-transparent text-balance flex items-center space-x-2">
              <Settings className="w-5 h-5 text-zinc-900" />
              <span>Cài Đặt Hệ Thống</span>
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              Kết nối Meta Graph API v21.0, Verify Token, phân quyền và cấu hình vận chuyển
            </p>
          </div>

          <button
            onClick={handleSave}
            className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold flex items-center space-x-2 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-xs"
          >
            <Save className="w-4 h-4" />
            <span>Lưu tất cả cấu hình</span>
          </button>
        </div>

        {saveSuccessMsg && (
          <div className="p-3 bg-zinc-900 text-white rounded-xl text-xs font-medium flex items-center space-x-2 animate-in fade-in shadow-xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>Cấu hình hệ thống đã được lưu thành công!</span>
          </div>
        )}

        {/* Tabs Layout */}
        <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden flex flex-col md:flex-row min-h-[580px]">
          {/* Settings Left Navigation */}
          <div className="w-full md:w-60 border-b md:border-b-0 md:border-r border-zinc-200/80 p-3 space-y-1 bg-zinc-50/50">
            <button
              onClick={() => setActiveTab("META_DIRECT")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center justify-between active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "META_DIRECT"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>Facebook (Meta Direct)</span>
            </button>

            <button
              onClick={() => setActiveTab("PANCAKE_API")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "PANCAKE_API"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>Pancake API</span>
            </button>

            <button
              onClick={() => setActiveTab("CHANNELS")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "CHANNELS"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>Danh sách kênh</span>
            </button>

            <button
              onClick={() => setActiveTab("ROUTING")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "ROUTING"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>Chia hội thoại Sale</span>
            </button>

            <button
              onClick={() => setActiveTab("TAGS")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "TAGS"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>Quản lý thẻ Tag</span>
            </button>

            <button
              onClick={() => setActiveTab("RBAC")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "RBAC"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>Phân quyền (RBAC)</span>
            </button>

            <button
              onClick={() => setActiveTab("CARRIERS")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "CARRIERS"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>Đối tác vận chuyển</span>
            </button>
          </div>

          {/* Tab Content */}
          <div className="flex-1 p-6 overflow-y-auto">
            {/* TAB: META FACEBOOK DIRECT */}
            {activeTab === "META_DIRECT" && (
              <div className="space-y-4">
                <div className="border-b border-zinc-200 pb-2.5">
                  <h2 className="text-xs font-semibold text-zinc-900">
                    Kết nối Fanpage qua Meta Graph API v21.0
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Kết nối trực tiếp, tùy chỉnh Webhook URL và Verify Token độc lập
                  </p>
                </div>

                {/* 1. KHỐI TÙY CHỈNH WEBHOOK URL & VERIFY TOKEN */}
                <div className="p-4 rounded-lg bg-zinc-50 border border-zinc-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-xs text-zinc-900">
                      Cấu hình Webhook & Verify Token
                    </span>
                    <button
                      onClick={handleSaveWebhookConfig}
                      className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium cursor-pointer"
                    >
                      Lưu cấu hình
                    </button>
                  </div>

                  {savedWebhookSuccess && (
                    <div className="p-2 bg-zinc-900 text-white rounded text-xs font-medium">
                      Đã lưu cấu hình Webhook thành công!
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {/* Public Domain / ngrok URL */}
                    <div>
                      <label className="text-zinc-600 block mb-1">
                        Tên miền công khai hoặc URL ngrok (Nếu chạy Localhost)
                      </label>
                      <input
                        type="text"
                        value={publicDomain}
                        onChange={(e) => setPublicDomain(e.target.value)}
                        placeholder="VD: https://xxxx.ngrok-free.app hoặc domain của bạn"
                        className="w-full p-2 bg-white border border-zinc-200 rounded text-xs text-zinc-800 outline-hidden focus:border-zinc-400"
                      />
                    </div>

                    {/* Verify Token Input */}
                    <div>
                      <label className="text-zinc-600 block mb-1">
                        Verify Token (Chuỗi mã bạn đã đặt trên developers.facebook.com)
                      </label>
                      <input
                        type="text"
                        value={customVerifyToken}
                        onChange={(e) => setCustomVerifyToken(e.target.value)}
                        placeholder="Nhập chuỗi Verify Token của bạn..."
                        className="w-full p-2 bg-white border border-zinc-200 rounded text-xs font-mono text-zinc-900 outline-hidden focus:border-zinc-400"
                      />
                    </div>
                  </div>

                  {/* Generated Webhook URL to Copy into Meta */}
                  <div className="bg-white p-2.5 rounded border border-zinc-200 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">
                        Callback URL hoàn chỉnh để dán vào Meta Developer:
                      </span>
                      <button
                        onClick={handleCopyFbWebhook}
                        className="text-zinc-900 hover:underline font-medium"
                      >
                        {copiedFbWebhook ? "Đã chép URL!" : "Sao chép Callback URL"}
                      </button>
                    </div>
                    <div
                      suppressHydrationWarning
                      className="font-mono text-xs text-zinc-800 bg-zinc-50 p-2 rounded select-all border border-zinc-100"
                    >
                      {isMounted ? computedWebhookUrl : "http://localhost:3000/api/webhooks/facebook"}
                    </div>
                    <p className="text-[10px] text-zinc-400">
                      Khi bấm &quot;Xác minh và lưu&quot; trên Meta, Facebook sẽ gửi Verify Token về URL trên để xác thực.
                    </p>
                  </div>
                </div>

                {/* 2. DANH SÁCH CÁC FANPAGE ĐÃ KẾT NỐI */}
                <div className="p-4 border border-zinc-200 rounded-xl bg-white space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-xs text-zinc-900">
                        Danh sách Fanpage đang kết nối ({connectedPages.length} trang)
                      </h3>
                      <p className="text-[11px] text-zinc-500">
                        Tất cả các trang này sẽ được đồng bộ tin nhắn, gộp hộp thư và quản lý đơn hàng tập trung
                      </p>
                    </div>
                    <Link
                      href="/pages"
                      className="text-xs text-blue-600 hover:underline font-medium"
                    >
                      Cấu hình Gộp trang & Kho →
                    </Link>
                  </div>

                  {connectedPages.length === 0 ? (
                    <div className="p-4 bg-zinc-50 rounded-lg text-center text-xs text-zinc-400">
                      Chưa có Fanpage nào được kết nối. Vui lòng nhập Token bên dưới để kết nối trang đầu tiên.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {connectedPages.map((page) => (
                        <div
                          key={page.pageId}
                          className="p-3 bg-zinc-50 border border-zinc-200 rounded-lg flex items-center justify-between"
                        >
                          <div className="flex items-center space-x-2.5 overflow-hidden">
                            {page.pageAvatar ? (
                              <img
                                src={page.pageAvatar}
                                alt={page.pageName}
                                className="w-9 h-9 rounded-full object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                                {page.pageName.charAt(0)}
                              </div>
                            )}
                            <div className="truncate">
                              <h4 className="text-xs font-semibold text-zinc-900 truncate">
                                {page.pageName}
                              </h4>
                              <p className="text-[11px] text-zinc-400 font-mono">
                                ID: {page.pageId}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0">
                            <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              Đang kết nối
                            </span>
                            <button
                              onClick={() => handleRemovePage(page.pageId)}
                              title="Ngắt kết nối trang này"
                              className="p-1 text-zinc-400 hover:text-rose-600 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. KẾT NỐI THÊM FANPAGE MỚI */}
                <div className="p-4 border border-zinc-200 rounded-xl bg-white space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="font-semibold text-xs text-zinc-900 block">
                        + Kết nối thêm Fanpage mới (Page Access Token)
                      </label>
                      <span className="text-[11px] text-zinc-500">
                        Nhập Page Access Token để thêm fanpage tiếp theo vào hệ thống
                      </span>
                    </div>
                    <a
                      href="https://developers.facebook.com/tools/explorer/"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-blue-600 hover:underline flex items-center space-x-1 font-medium"
                    >
                      <span>Mở Graph API Explorer</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <textarea
                    rows={2}
                    value={fbPageToken}
                    onChange={(e) => setFbPageToken(e.target.value)}
                    placeholder="Dán mã Page Access Token (bắt đầu bằng EAAU... hoặc EAAK...) của Fanpage mới..."
                    className="w-full p-2 border border-zinc-200 rounded text-xs font-mono bg-zinc-50 focus:bg-white outline-hidden focus:border-zinc-400"
                  />

                  {fbError && (
                    <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs font-semibold flex items-center space-x-1.5">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{fbError}</span>
                    </div>
                  )}

                  {fbConnectSuccess && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center space-x-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        Đã kết nối thành công: <strong>{fbConnectSuccess.name}</strong> (ID: {fbConnectSuccess.id})
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-end pt-1">
                    <button
                      onClick={handleTestMetaDirect}
                      disabled={isTestingFb}
                      className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-white font-medium text-xs rounded-lg shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isTestingFb ? "animate-spin" : ""}`} />
                      <span>{isTestingFb ? "Đang xác thực với Meta..." : "Kiểm tra Token & Kết Nối Thêm Page"}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: PANCAKE API GATEWAY */}
            {activeTab === "PANCAKE_API" && (
              <div className="space-y-5">
                <div className="border-b border-gray-100 pb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-extrabold text-gray-900 flex items-center space-x-1.5">
                      <KeyRound className="w-4 h-4 text-blue-600" />
                      <span>Cấu Hình Pancake Cloud Gateway (Pages, POS, CRM)</span>
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      (Tùy chọn) Chỉ cần nếu shop của bạn đang có sẵn tài khoản trả phí trên Pancake
                    </p>
                  </div>
                </div>

                <div className="p-4 border border-gray-200 rounded-xl bg-white space-y-2.5 shadow-2xs">
                  <h4 className="text-xs font-bold text-gray-900">Pancake Pages Token</h4>
                  <input
                    type="password"
                    value={pancakeConfig.pageAccessToken}
                    onChange={(e) =>
                      setPancakeConfig({ ...pancakeConfig, pageAccessToken: e.target.value })
                    }
                    className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-gray-50 font-mono"
                  />
                </div>
              </div>
            )}

            {/* TAB 1: KẾT NỐI KÊNH */}
            {activeTab === "CHANNELS" && (
              <div className="space-y-5">
                <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                  <div>
                    <h2 className="text-sm font-extrabold text-gray-900">Danh sách Kênh Kết Nối</h2>
                    <p className="text-xs text-gray-500">
                      Quản lý các Fanpage Facebook và Zalo OA đang hoạt động
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {channels.map((ch) => (
                    <div
                      key={ch.id}
                      className="p-4 border border-gray-200 rounded-xl flex items-center justify-between bg-white hover:border-blue-300 transition-all shadow-2xs"
                    >
                      <div className="flex items-center space-x-3.5">
                        <img
                          src={ch.avatar}
                          alt={ch.name}
                          className="w-11 h-11 rounded-2xl object-cover ring-2 ring-gray-100"
                        />
                        <div>
                          <div className="flex items-center space-x-2">
                            <h4 className="text-xs font-extrabold text-gray-900">{ch.name}</h4>
                            <span
                              className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded ${
                                ch.platform === "FACEBOOK"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-sky-100 text-sky-800"
                              }`}
                            >
                              {ch.platform === "FACEBOOK" ? "Facebook Page" : "Zalo OA"}
                            </span>
                          </div>
                          <p className="text-[10px] text-gray-400 mt-0.5">
                            External ID: {ch.externalId} • Webhook: 🟢 Đang hoạt động
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 2: CHIA HỘI THOẠI & SALE */}
            {activeTab === "ROUTING" && (
              <div className="space-y-4">
                <div className="border-b border-gray-100 pb-3">
                  <h2 className="text-sm font-extrabold text-gray-900">
                    Cài Đặt Chia Hội Thoại Tự Động Cho Sale
                  </h2>
                </div>

                <div className="space-y-3">
                  <label className="p-3.5 border border-blue-600 bg-blue-50/50 rounded-xl flex items-start space-x-3 cursor-pointer">
                    <input
                      type="radio"
                      name="routing"
                      defaultChecked
                      className="mt-0.5 text-blue-600"
                    />
                    <div>
                      <strong className="text-xs text-gray-900 block">
                        Xoay vòng Round-robin (Được đề xuất)
                      </strong>
                      <span className="text-[11px] text-gray-600">
                        Mỗi khách hàng nhắn tin mới sẽ được chia lần lượt đều đặn cho các nhân viên Sale đang ở trạng thái Online.
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            )}

            {/* TAB 3: QUẢN LÝ THẺ TAG */}
            {activeTab === "TAGS" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                  <h2 className="text-sm font-extrabold text-gray-900">Danh Sách Thẻ Hội Thoại</h2>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {tags.map((tag) => (
                    <div
                      key={tag.id}
                      className="p-3.5 border border-gray-200 rounded-xl flex items-center justify-between bg-white shadow-2xs"
                    >
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-lg ${tag.bgColor} ${tag.textColor}`}
                      >
                        {tag.name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 4: MA TRẬN PHÂN QUYỀN RBAC */}
            {activeTab === "RBAC" && (
              <div className="space-y-4">
                <div className="border-b border-gray-100 pb-3">
                  <h2 className="text-sm font-extrabold text-gray-900">
                    Ma Trận Phân Quyền Chi Tiết (RBAC Matrix)
                  </h2>
                </div>

                <div className="overflow-x-auto border border-gray-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase">
                      <tr>
                        <th className="py-2.5 px-3">Chức năng / Quyền hạn</th>
                        <th className="py-2.5 px-3 text-center">Admin</th>
                        <th className="py-2.5 px-3 text-center">Marketing</th>
                        <th className="py-2.5 px-3 text-center">Sale</th>
                        <th className="py-2.5 px-3 text-center">Kho</th>
                        <th className="py-2.5 px-3 text-center">Kế toán</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {Object.entries(rbacMatrix).map(([permKey, roles]) => (
                        <tr key={permKey} className="hover:bg-gray-50/50">
                          <td className="py-2.5 px-3 font-semibold text-gray-800">
                            {permKey === "view_conversations" && "Xem hội thoại khách"}
                            {permKey === "reply_messages" && "Nhắn tin phản hồi khách"}
                            {permKey === "create_orders" && "Tạo đơn hàng POS"}
                            {permKey === "edit_orders" && "Sửa thông tin đơn hàng"}
                            {permKey === "view_cost_price" && "Xem giá vốn sản phẩm"}
                            {permKey === "manage_inventory" && "Điều chỉnh tồn kho"}
                            {permKey === "push_to_carrier" && "Đẩy đơn sang ĐVVC"}
                            {permKey === "view_ads_metrics" && "Xem chi phí Ads & ROAS"}
                          </td>
                          {["Admin", "Marketing", "Sale", "Kho", "KeToan"].map((role) => {
                            const val = roles[role as keyof typeof roles];
                            return (
                              <td key={role} className="py-2.5 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={val}
                                  onChange={() =>
                                    toggleRbac(permKey as keyof typeof rbacMatrix, role)
                                  }
                                  className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 5: ĐỐI TÁC VẬN CHUYỂN */}
            {activeTab === "CARRIERS" && (
              <div className="space-y-4">
                <div className="border-b border-gray-100 pb-3">
                  <h2 className="text-sm font-extrabold text-gray-900">
                    Cấu Hình API Token & Đơn Vị Vận Chuyển
                  </h2>
                </div>

                <div className="space-y-3">
                  {[
                    { name: "Giao Hàng Nhanh (GHN)", code: "GHN" as CarrierProvider, token: "ghn_prod_token_99182371" },
                    { name: "Giao Hàng Tiết Kiệm (GHTK)", code: "GHTK" as CarrierProvider, token: "ghtk_token_a8849201" },
                    { name: "Shopee Xpress (SPX)", code: "SPX" as CarrierProvider, token: "spx_api_secret_4481920" },
                    { name: "Viettel Post", code: "VIETTEL_POST" as CarrierProvider, token: "vtpost_token_77192" },
                    { name: "J&T Express", code: "JT_EXPRESS" as CarrierProvider, token: "jt_api_key_88410" },
                  ].map((carrier) => (
                    <div
                      key={carrier.code}
                      className="p-4 border border-gray-200 rounded-xl bg-white space-y-2.5 shadow-2xs"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-gray-900">{carrier.name}</h4>
                        <div className="flex items-center space-x-2">
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            🟢 Đã kích hoạt
                          </span>
                          <button
                            onClick={() => openCarrierConfig(carrier.code)}
                            className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg flex items-center space-x-1"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Cấu hình chi tiết</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modals */}
      <ConnectChannelModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
      />

      <CarrierConfigModal
        isOpen={isCarrierModalOpen}
        onClose={() => setIsCarrierModalOpen(false)}
        carrierCode={selectedCarrierToConfig}
      />
    </>
  );
}
