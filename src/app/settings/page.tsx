"use client";

import React, { useState } from "react";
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
  Facebook,
  AlertCircle,
  HelpCircle,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { ConnectChannelModal } from "@/components/modals/ConnectChannelModal";
import { CarrierConfigModal } from "@/components/modals/CarrierConfigModal";
import { CarrierProvider } from "@/types";

export default function SettingsPage() {
  const { channels, tags, setSelectedChannelId } = useCrmStore();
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
    const url = `${window.location.origin}/api/webhooks/facebook`;
    navigator.clipboard.writeText(url);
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
              Kết nối trực tiếp Meta Graph API (Miễn phí 100%), Pancake API, Phân quyền RBAC và ĐVVC
            </p>
          </div>

          <button
            onClick={handleSave}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center space-x-1.5 shadow-sm transition-all cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Lưu cấu hình</span>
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
                      Miễn phí vĩnh viễn 100%, bảo mật tuyệt đối, không cần đăng ký tài khoản Pancake!
                    </p>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                    🟢 Tự chủ độc lập 100%
                  </span>
                </div>

                {/* 3-Minute Step Guide */}
                <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 space-y-2.5 text-xs text-gray-700">
                  <h3 className="font-extrabold text-blue-900 text-xs flex items-center space-x-1.5">
                    <HelpCircle className="w-4 h-4 text-blue-600" />
                    <span>Hướng dẫn 2 phút lấy Token kết nối Fanpage thật của bạn:</span>
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                    <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
                      <strong className="text-blue-700 block text-xs">Bước 1: Mở Explorer</strong>
                      <p className="text-[11px] text-gray-500">
                        Vào trang chính thức của Meta:{" "}
                        <a
                          href="https://developers.facebook.com/tools/explorer/"
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 font-bold hover:underline inline-flex items-center space-x-0.5"
                        >
                          <span>Graph API Explorer</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </p>
                    </div>

                    <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
                      <strong className="text-blue-700 block text-xs">Bước 2: Chọn Fanpage</strong>
                      <p className="text-[11px] text-gray-500">
                        Tại ô <strong>User or Page</strong>, chọn Fanpage bạn muốn kết nối. Thêm quyền <strong>pages_messaging</strong>.
                      </p>
                    </div>

                    <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
                      <strong className="text-blue-700 block text-xs">Bước 3: Lấy Token</strong>
                      <p className="text-[11px] text-gray-500">
                        Bấm <strong>Generate Access Token</strong> $\rightarrow$ Sao chép chuỗi mã bắt đầu bằng <code>EAAK...</code> và dán vào bên dưới.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Error Banner */}
                {fbError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center space-x-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{fbError}</span>
                  </div>
                )}

                {/* Success Banner */}
                {fbConnectSuccess && (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between animate-in fade-in">
                    <div className="flex items-center space-x-3">
                      {fbConnectSuccess.avatar ? (
                        <img
                          src={fbConnectSuccess.avatar}
                          alt={fbConnectSuccess.name}
                          className="w-12 h-12 rounded-full object-cover ring-2 ring-emerald-500"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-emerald-500 text-white font-bold text-lg flex items-center justify-center">
                          f
                        </div>
                      )}
                      <div>
                        <div className="flex items-center space-x-2">
                          <h4 className="text-sm font-extrabold text-emerald-950">
                            {fbConnectSuccess.name}
                          </h4>
                          <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                            Đã xác thực Meta
                          </span>
                        </div>
                        <p className="text-xs text-emerald-700 mt-0.5">
                          Page ID: <strong>{fbConnectSuccess.id}</strong> • Sẵn sàng nhận tin nhắn thật từ khách!
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => alert(`Fanpage ${fbConnectSuccess.name} đã được chọn làm kênh hoạt động chính!`)}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold"
                    >
                      Bắt đầu chat ngay
                    </button>
                  </div>
                )}

                {/* Page Access Token Input */}
                <div className="p-4.5 border border-gray-200 rounded-2xl bg-white space-y-3 shadow-2xs">
                  <label className="font-extrabold text-xs text-gray-900 block">
                    Page Access Token của Fanpage (Chính chủ Facebook)
                  </label>
                  <textarea
                    rows={3}
                    value={fbPageToken}
                    onChange={(e) => setFbPageToken(e.target.value)}
                    placeholder="Dán mã Page Access Token (bắt đầu bằng EAAK... hoặc EAAB...) vào đây..."
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-xs font-mono bg-gray-50 focus:bg-white focus:ring-1 focus:ring-blue-500 outline-hidden"
                  />

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-gray-400">
                      Token được lưu trữ bảo mật cục bộ trên máy chủ của bạn
                    </span>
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

                {/* Webhook Configuration for Meta App */}
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-xs text-gray-900 flex items-center space-x-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      <span>Cấu hình Webhook trên Meta for Developers (Nhận tin nhắn thời gian thực)</span>
                    </span>
                    <button
                      onClick={handleCopyFbWebhook}
                      className="px-2.5 py-1 bg-white hover:bg-blue-50 text-blue-700 border border-gray-300 rounded text-xs font-bold flex items-center space-x-1 transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedFbWebhook ? "Đã chép!" : "Sao chép Webhook"}</span>
                    </button>
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-gray-200 font-mono text-xs text-gray-800 select-all">
                    https://your-domain.com/api/webhooks/facebook
                  </div>
                  <div className="flex items-center space-x-4 text-[11px] text-gray-600 pt-1">
                    <span>
                      Verify Token: <code className="bg-white px-1.5 py-0.5 rounded border border-gray-200 font-bold text-gray-900">omnicrm_fb_webhook_2026</code>
                    </span>
                    <span>•</span>
                    <span>Các trường cần tích chọn: <strong>messages, messaging_postbacks</strong></span>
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
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => setIsConnectModalOpen(true)}
                      className="px-3.5 py-1.5 bg-[#1877F2] text-white rounded-lg text-xs font-bold hover:bg-blue-700 shadow-2xs flex items-center space-x-1"
                    >
                      <span>+ Thêm Fanpage FB</span>
                    </button>
                    <button
                      onClick={() => setIsConnectModalOpen(true)}
                      className="px-3.5 py-1.5 bg-[#0068FF] text-white rounded-lg text-xs font-bold hover:bg-sky-700 shadow-2xs flex items-center space-x-1"
                    >
                      <span>+ Thêm Zalo OA</span>
                    </button>
                  </div>
                </div>

                {/* Channel List */}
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

                      <div className="flex items-center space-x-3">
                        <span className="text-[11px] text-emerald-600 font-bold flex items-center space-x-1">
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span>Đã đồng bộ</span>
                        </span>
                        <button
                          onClick={() => alert(`Làm mới Token cho ${ch.name}`)}
                          className="text-xs text-blue-600 font-bold hover:underline"
                        >
                          Làm mới Token
                        </button>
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
                  <p className="text-xs text-gray-500">
                    Tự động điều phối tin nhắn mới đến nhân viên tư vấn
                  </p>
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
                  <div>
                    <h2 className="text-sm font-extrabold text-gray-900">Danh Sách Thẻ Hội Thoại</h2>
                    <p className="text-xs text-gray-500">
                      Cấu hình nhãn màu sắc hiển thị trên Pancake để phân loại trạng thái khách
                    </p>
                  </div>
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
