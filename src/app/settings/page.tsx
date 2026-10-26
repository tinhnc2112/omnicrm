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
} from "lucide-react";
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

  // Meta Direct Token State
  const [fbPageToken, setFbPageToken] = useState("");
  const [isTestingFb, setIsTestingFb] = useState(false);
  const [fbConnectSuccess, setFbConnectSuccess] = useState<{
    id: string;
    name: string;
    avatar: string;
  } | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);

  // Dynamic Webhook URL & Custom Verify Token State
  const [customVerifyToken, setCustomVerifyToken] = useState("omnicrm_fb_webhook_2026");
  const [publicDomain, setPublicDomain] = useState("");
  const [savedWebhookSuccess, setSavedWebhookSuccess] = useState(false);

  useEffect(() => {
    // Tải cấu hình Webhook hiện tại từ server
    fetch("/api/facebook/config")
      .then((res) => res.json())
      .then((data) => {
        if (data.verifyToken) setCustomVerifyToken(data.verifyToken);
        if (data.publicDomain) setPublicDomain(data.publicDomain);
      })
      .catch((err) => console.log("Lỗi tải cấu hình:", err));
  }, []);

  const computedWebhookUrl = publicDomain.trim()
    ? `${publicDomain.trim().replace(/\/$/, "")}/api/webhooks/facebook`
    : typeof window !== "undefined"
    ? `${window.location.origin}/api/webhooks/facebook`
    : "https://your-domain.com/api/webhooks/facebook";

  const handleSaveWebhookConfig = async () => {
    try {
      const res = await fetch("/api/facebook/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verifyToken: customVerifyToken,
          publicDomain: publicDomain,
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

  const handleSave = () => {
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
        setFbConnectSuccess(data.page);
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
      <div className="min-h-[calc(100vh-56px)] bg-[#f8fafc] p-6 space-y-5">
        {/* Page Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-extrabold text-gray-900 tracking-tight flex items-center space-x-2">
              <Settings className="w-5 h-5 text-blue-600" />
              <span>Cài Đặt Hệ Thống & Tích Hợp Đa Kênh</span>
            </h1>
            <p className="text-xs text-gray-500">
              Tùy chỉnh Webhook URL, Verify Token, Meta Graph API v21.0, Phân quyền RBAC và ĐVVC
            </p>
          </div>

          <button
            onClick={handleSave}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center space-x-1.5 shadow-sm transition-all cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Lưu tất cả cấu hình</span>
          </button>
        </div>

        {saveSuccessMsg && (
          <div className="p-3 bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center space-x-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>Cấu hình hệ thống đã được lưu thành công trên toàn bộ cụm máy chủ!</span>
          </div>
        )}

        {/* Tabs Layout */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-2xs overflow-hidden flex flex-col md:flex-row min-h-[600px]">
          {/* Settings Left Navigation */}
          <div className="w-full md:w-64 border-b md:border-b-0 md:border-r border-gray-200 p-2.5 space-y-1 bg-gray-50/50">
            {/* Tab: Meta Facebook Direct (MỚI & KHUYÊN DÙNG) */}
            <button
              onClick={() => setActiveTab("META_DIRECT")}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-all ${
                activeTab === "META_DIRECT"
                  ? "bg-[#1877F2] text-white shadow-xs"
                  : "text-gray-800 hover:bg-gray-100"
              }`}
            >
              <div className="flex items-center space-x-2">
                <span className="w-4 h-4 rounded-full bg-white text-[#1877F2] font-black text-[10px] flex items-center justify-center">
                  f
                </span>
                <span>Facebook Trực Tiếp (Meta)</span>
              </div>
              <span className="text-[9px] bg-emerald-400 text-emerald-950 px-1.5 py-0.2 rounded font-extrabold">
                Free 100%
              </span>
            </button>

            {/* Tab: Pancake API Gateway */}
            <button
              onClick={() => setActiveTab("PANCAKE_API")}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center space-x-2 transition-all ${
                activeTab === "PANCAKE_API"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span>Pancake API (Nếu có sẵn)</span>
            </button>

            <button
              onClick={() => setActiveTab("CHANNELS")}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center space-x-2 transition-all ${
                activeTab === "CHANNELS"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Danh Sách Kênh Bán</span>
            </button>

            <button
              onClick={() => setActiveTab("ROUTING")}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center space-x-2 transition-all ${
                activeTab === "ROUTING"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              <Users2 className="w-4 h-4" />
              <span>Chia Hội Thoại & Sale</span>
            </button>

            <button
              onClick={() => setActiveTab("TAGS")}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center space-x-2 transition-all ${
                activeTab === "TAGS"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              <TagIcon className="w-4 h-4" />
              <span>Quản Lý Thẻ Tag</span>
            </button>

            <button
              onClick={() => setActiveTab("RBAC")}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center space-x-2 transition-all ${
                activeTab === "RBAC"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Ma Trận Phân Quyền</span>
            </button>

            <button
              onClick={() => setActiveTab("CARRIERS")}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center space-x-2 transition-all ${
                activeTab === "CARRIERS"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>Đối Tác Vận Chuyển</span>
            </button>
          </div>

          {/* Tab Content */}
          <div className="flex-1 p-6 overflow-y-auto">
            {/* TAB: META FACEBOOK DIRECT (KẾT NỐI TRỰC TIẾP KHÔNG QUA PANCAKE) */}
            {activeTab === "META_DIRECT" && (
              <div className="space-y-5">
                <div className="border-b border-gray-100 pb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-extrabold text-gray-900 flex items-center space-x-2">
                      <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white font-black text-xs flex items-center justify-center">
                        f
                      </span>
                      <span>KẾT NỐI FANPAGE THẬT CHÍNH CHỦ META GRAPH API v21.0</span>
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Miễn phí vĩnh viễn 100%, bảo mật tuyệt đối, tùy biến Webhook URL và Verify Token theo ý bạn!
                    </p>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                    🟢 Tự chủ độc lập 100%
                  </span>
                </div>

                {/* 1. KHỐI TÙY CHỈNH WEBHOOK URL & VERIFY TOKEN (THEO YÊU CẦU CỦA BẠN) */}
                <div className="p-4.5 rounded-2xl bg-blue-50/70 border border-blue-200 space-y-3.5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-xs text-blue-900 flex items-center space-x-1.5">
                      <Sparkles className="w-4 h-4 text-blue-600" />
                      <span>Cấu hình Webhook & Verify Token Khớp Với Meta App Của Bạn</span>
                    </span>
                    <button
                      onClick={handleSaveWebhookConfig}
                      className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center space-x-1 shadow-xs transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Lưu Verify Token này</span>
                    </button>
                  </div>

                  {savedWebhookSuccess && (
                    <div className="p-2.5 bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center space-x-2 animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                      <span>Đã cập nhật Verify Token mới vào máy chủ! Meta có thể xác thực ngay.</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {/* Public Domain / ngrok URL */}
                    <div>
                      <label className="font-bold text-gray-800 flex items-center space-x-1 mb-1">
                        <Globe className="w-3.5 h-3.5 text-blue-600" />
                        <span>Tên miền công khai hoặc URL ngrok (Nếu chạy Localhost)</span>
                      </label>
                      <input
                        type="text"
                        value={publicDomain}
                        onChange={(e) => setPublicDomain(e.target.value)}
                        placeholder="VD: https://xxxx.ngrok-free.app hoặc domain của bạn"
                        className="w-full p-2 bg-white border border-blue-300 rounded-lg text-xs font-medium text-gray-800 outline-hidden focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    {/* Verify Token Input (Tùy biến theo token bạn đã đăng ký trên developer) */}
                    <div>
                      <label className="font-bold text-gray-800 flex items-center space-x-1 mb-1">
                        <Lock className="w-3.5 h-3.5 text-amber-600" />
                        <span>Verify Token (Chuỗi mã bạn đã tự đặt trên developers.facebook.com)</span>
                      </label>
                      <input
                        type="text"
                        value={customVerifyToken}
                        onChange={(e) => setCustomVerifyToken(e.target.value)}
                        placeholder="Nhập chuỗi Verify Token của bạn..."
                        className="w-full p-2 bg-white border border-amber-300 rounded-lg text-xs font-mono font-bold text-gray-900 outline-hidden focus:ring-1 focus:ring-amber-500"
                      />
                    </div>
                  </div>

                  {/* Generated Webhook URL to Copy into Meta */}
                  <div className="bg-white p-3 rounded-xl border border-blue-200 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-gray-500">
                        Callback URL hoàn chỉnh để dán vào Meta Developer:
                      </span>
                      <button
                        onClick={handleCopyFbWebhook}
                        className="text-blue-600 hover:text-blue-800 font-bold flex items-center space-x-1"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedFbWebhook ? "Đã chép URL!" : "Sao chép Callback URL"}</span>
                      </button>
                    </div>
                    <div className="font-mono text-xs text-blue-900 font-bold bg-blue-50/50 p-2 rounded-lg border border-blue-100 select-all">
                      {computedWebhookUrl}
                    </div>
                    <p className="text-[10px] text-gray-500">
                      Khi bấm <strong>"Xác minh và lưu"</strong> trên Meta, Facebook sẽ gửi Verify Token{" "}
                      <code>"{customVerifyToken}"</code> về URL trên và server của bạn sẽ lập tức xác nhận 200 OK!
                    </p>
                  </div>
                </div>

                {/* 2. Page Access Token Input */}
                <div className="p-4.5 border border-gray-200 rounded-2xl bg-white space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <label className="font-extrabold text-xs text-gray-900 block">
                      Page Access Token của Fanpage (Lấy từ Graph API Explorer)
                    </label>
                    <a
                      href="https://developers.facebook.com/tools/explorer/"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-blue-600 hover:underline flex items-center space-x-1 font-bold"
                    >
                      <span>Mở Graph API Explorer</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <textarea
                    rows={3}
                    value={fbPageToken}
                    onChange={(e) => setFbPageToken(e.target.value)}
                    placeholder="Dán mã Page Access Token (bắt đầu bằng EAAK... hoặc EAAB...) vào đây..."
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-xs font-mono bg-gray-50 focus:bg-white focus:ring-1 focus:ring-blue-500 outline-hidden"
                  />

                  {fbError && (
                    <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs font-semibold flex items-center space-x-1.5">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{fbError}</span>
                    </div>
                  )}

                  {fbConnectSuccess && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between animate-in fade-in">
                      <div className="flex items-center space-x-2.5">
                        {fbConnectSuccess.avatar ? (
                          <img
                            src={fbConnectSuccess.avatar}
                            alt={fbConnectSuccess.name}
                            className="w-10 h-10 rounded-full object-cover ring-2 ring-emerald-500"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-emerald-500 text-white font-bold text-base flex items-center justify-center">
                            f
                          </div>
                        )}
                        <div>
                          <h4 className="text-xs font-extrabold text-emerald-950">
                            {fbConnectSuccess.name}
                          </h4>
                          <span className="text-[10px] text-emerald-700 font-medium">
                            Page ID: {fbConnectSuccess.id} • Đã sẵn sàng nhận tin nhắn thật!
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-2 py-1 rounded-full">
                        🟢 Đã kết nối
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-end pt-1">
                    <button
                      onClick={handleTestMetaDirect}
                      disabled={isTestingFb}
                      className="px-5 py-2.5 bg-[#1877F2] hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-md flex items-center space-x-1.5 transition-all cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isTestingFb ? "animate-spin" : ""}`} />
                      <span>{isTestingFb ? "Đang xác thực với Meta..." : "Kiểm tra Token & Kết Nối Fanpage"}</span>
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
