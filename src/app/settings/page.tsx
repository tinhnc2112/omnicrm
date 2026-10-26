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
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { ConnectChannelModal } from "@/components/modals/ConnectChannelModal";
import { CarrierConfigModal } from "@/components/modals/CarrierConfigModal";
import { CarrierProvider } from "@/types";

export default function SettingsPage() {
  const { channels, tags } = useCrmStore();
  const [activeTab, setActiveTab] = useState<
    "PANCAKE_API" | "CHANNELS" | "ROUTING" | "TAGS" | "RBAC" | "CARRIERS"
  >("PANCAKE_API");
  const [saveSuccessMsg, setSaveSuccessMsg] = useState(false);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [isCarrierModalOpen, setIsCarrierModalOpen] = useState(false);
  const [selectedCarrierToConfig, setSelectedCarrierToConfig] = useState<CarrierProvider>("GHN");
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [isTestingPancake, setIsTestingPancake] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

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

  const handleCopyWebhook = () => {
    const url = `${window.location.origin}/api/webhooks/pancake`;
    navigator.clipboard.writeText(url);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const handleTestPancakeConnection = () => {
    setIsTestingPancake(true);
    setTestResult(null);
    setTimeout(() => {
      setIsTestingPancake(false);
      setTestResult("Kết nối thành công! Đã nhận diện được 3 Fanpage và Kho Gia Vị 1 trên Pancake.");
    }, 1200);
  };

  return (
    <>
      <div className="min-h-[calc(100vh-56px)] bg-[#f8fafc] p-6 space-y-5">
        {/* Page Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-extrabold text-gray-900 tracking-tight flex items-center space-x-2">
              <Settings className="w-5 h-5 text-blue-600" />
              <span>Cài Đặt Hệ Thống & Tích Hợp API</span>
            </h1>
            <p className="text-xs text-gray-500">
              Kết nối Pancake Pages, POS, CRM, Chia số tự động, Phân quyền RBAC và Đơn vị vận chuyển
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
          <div className="w-full md:w-60 border-b md:border-b-0 md:border-r border-gray-200 p-2.5 space-y-1 bg-gray-50/50">
            {/* Tab: Pancake API Gateway (MỚI) */}
            <button
              onClick={() => setActiveTab("PANCAKE_API")}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold flex items-center space-x-2 transition-all ${
                activeTab === "PANCAKE_API"
                  ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs"
                  : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              <KeyRound className="w-4 h-4 text-amber-300" />
              <span>Pancake API Gateway</span>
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
              <span>Kết nối Đa Kênh</span>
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
            {/* TAB: PANCAKE API GATEWAY (MỚI) */}
            {activeTab === "PANCAKE_API" && (
              <div className="space-y-5">
                <div className="border-b border-gray-100 pb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-extrabold text-gray-900 flex items-center space-x-1.5">
                      <KeyRound className="w-4 h-4 text-blue-600" />
                      <span>Cấu Hình Pancake Cloud Gateway (Pages, POS, CRM)</span>
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Kết nối tài khoản Pancake của shop để đồng bộ tin nhắn Fanpage và đẩy đơn hàng thật
                    </p>
                  </div>

                  <button
                    onClick={handleTestPancakeConnection}
                    disabled={isTestingPancake}
                    className="px-3.5 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isTestingPancake ? "animate-spin" : ""}`} />
                    <span>{isTestingPancake ? "Đang kiểm tra..." : "Kiểm tra kết nối API"}</span>
                  </button>
                </div>

                {testResult && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center space-x-2 animate-in fade-in">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{testResult}</span>
                  </div>
                )}

                {/* 1. Webhook Configuration Box */}
                <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-xs text-blue-900 flex items-center space-x-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      <span>Địa Chỉ Webhook Của Bạn (Dán vào mục Webhook trên Pancake)</span>
                    </span>
                    <button
                      onClick={handleCopyWebhook}
                      className="px-2.5 py-1 bg-white hover:bg-blue-100 text-blue-700 border border-blue-300 rounded text-xs font-bold flex items-center space-x-1 transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedWebhook ? "Đã chép!" : "Sao chép Webhook URL"}</span>
                    </button>
                  </div>
                  <div className="bg-white p-2.5 rounded-lg border border-blue-200 font-mono text-xs text-gray-800 select-all">
                    https://your-domain.com/api/webhooks/pancake
                  </div>
                  <p className="text-[11px] text-blue-800">
                    Verify Token bảo mật: <code className="bg-white px-1.5 py-0.5 rounded border border-blue-200 font-bold">pancake_crm_secret_2026</code>
                  </p>
                </div>

                {/* 2. Token Inputs */}
                <div className="space-y-4">
                  {/* Pancake Pages API */}
                  <div className="p-4 border border-gray-200 rounded-xl bg-white space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-gray-900 flex items-center space-x-1.5">
                        <span>1. Pancake Pages API (Lấy tin nhắn Fanpage & Chat)</span>
                      </h4>
                      <a
                        href="https://developer.pancake.biz/"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-blue-600 hover:underline flex items-center space-x-1 font-semibold"
                      >
                        <span>Tài liệu developer.pancake.biz</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 block mb-0.5 font-semibold">
                        Page Access Token (hoặc User Access Token)
                      </label>
                      <input
                        type="password"
                        value={pancakeConfig.pageAccessToken}
                        onChange={(e) =>
                          setPancakeConfig({ ...pancakeConfig, pageAccessToken: e.target.value })
                        }
                        placeholder="Dán Page Access Token lấy từ developer.pancake.biz..."
                        className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-gray-50 font-mono"
                      />
                    </div>
                  </div>

                  {/* Pancake POS API */}
                  <div className="p-4 border border-gray-200 rounded-xl bg-white space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-gray-900 flex items-center space-x-1.5">
                        <span>2. Pancake POS API (Đồng bộ Tồn kho & Tạo đơn)</span>
                      </h4>
                      <a
                        href="https://docs.pancake.biz/pos/api/"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-blue-600 hover:underline flex items-center space-x-1 font-semibold"
                      >
                        <span>Tài liệu docs.pancake.biz/pos/api</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] text-gray-400 block mb-0.5 font-semibold">
                          Mã Shop ID trên POS
                        </label>
                        <input
                          type="text"
                          value={pancakeConfig.posShopId}
                          onChange={(e) =>
                            setPancakeConfig({ ...pancakeConfig, posShopId: e.target.value })
                          }
                          placeholder="VD: 109823"
                          className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-400 block mb-0.5 font-semibold">
                          Pancake POS API Key (Secret Token)
                        </label>
                        <input
                          type="password"
                          value={pancakeConfig.posApiKey}
                          onChange={(e) =>
                            setPancakeConfig({ ...pancakeConfig, posApiKey: e.target.value })
                          }
                          placeholder="Lấy tại Cấu hình -> Kết nối bên thứ 3 -> Webhook/API..."
                          className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-gray-50 font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Pancake CRM API */}
                  <div className="p-4 border border-gray-200 rounded-xl bg-white space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-gray-900 flex items-center space-x-1.5">
                        <span>3. Pancake CRM API (Kiểm tra Lịch sử khách & Bom hàng)</span>
                      </h4>
                      <a
                        href="https://crm.pancake.vn/developers/"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-blue-600 hover:underline flex items-center space-x-1 font-semibold"
                      >
                        <span>Tài liệu crm.pancake.vn/developers</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] text-gray-400 block mb-0.5 font-semibold">
                          CRM Workspace ID
                        </label>
                        <input
                          type="text"
                          value={pancakeConfig.crmWorkspaceId}
                          onChange={(e) =>
                            setPancakeConfig({ ...pancakeConfig, crmWorkspaceId: e.target.value })
                          }
                          placeholder="VD: ws_pancake_crm_44910"
                          className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-400 block mb-0.5 font-semibold">
                          CRM API Key
                        </label>
                        <input
                          type="password"
                          value={pancakeConfig.crmApiKey}
                          onChange={(e) =>
                            setPancakeConfig({ ...pancakeConfig, crmApiKey: e.target.value })
                          }
                          placeholder="Lấy tại Cấu hình ứng dụng -> Webhook và API Key..."
                          className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-gray-50 font-mono"
                        />
                      </div>
                    </div>
                  </div>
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
                      Kết nối Facebook Fanpages (OAuth) và Zalo Official Account (QR Code / OAuth)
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

                {/* Mode "Gộp Trang" Switch */}
                <div className="bg-blue-50 border border-blue-200 p-3.5 rounded-xl flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-extrabold text-blue-900">
                      Chế độ "Gộp Trang" (Multi-Page Consolidation)
                    </h3>
                    <p className="text-[11px] text-blue-700 mt-0.5">
                      Nhân viên có thể trực và phản hồi tin nhắn từ tất cả các trang Fanpage & Zalo OA trên cùng 1 màn hình duy nhất
                    </p>
                  </div>
                  <span className="bg-blue-600 text-white text-[11px] font-bold px-3 py-1 rounded-full shadow-2xs">
                    Đang Bật
                  </span>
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
                    Cài Đặt Chia Hội Thoại Tự Động Cho Sale (Pancake Routing)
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

                  <label className="p-3.5 border border-gray-200 rounded-xl flex items-start space-x-3 cursor-pointer hover:bg-gray-50">
                    <input type="radio" name="routing" className="mt-0.5 text-blue-600" />
                    <div>
                      <strong className="text-xs text-gray-900 block">
                        Chia theo số lượng hội thoại chưa phản hồi
                      </strong>
                      <span className="text-[11px] text-gray-600">
                        Ưu tiên chia hội thoại cho nhân viên có ít khách hàng đang chờ xử lý nhất.
                      </span>
                    </div>
                  </label>

                  <label className="p-3.5 border border-gray-200 rounded-xl flex items-start space-x-3 cursor-pointer hover:bg-gray-50">
                    <input type="radio" name="routing" className="mt-0.5 text-blue-600" />
                    <div>
                      <strong className="text-xs text-gray-900 block">Thủ công (Không tự chia)</strong>
                      <span className="text-[11px] text-gray-600">
                        Sale nhận khách bằng cách tự nhận thủ công tại danh sách hội thoại chung.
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
                  <button
                    onClick={() => alert("Thêm thẻ mới")}
                    className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700"
                  >
                    + Tạo thẻ mới
                  </button>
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
                      <button
                        onClick={() => alert(`Chỉnh sửa thẻ ${tag.name}`)}
                        className="text-xs text-gray-400 hover:text-blue-600 font-semibold"
                      >
                        Sửa
                      </button>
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
                  <p className="text-xs text-gray-500">
                    Thiết lập giới hạn quyền hạn nghiêm ngặt cho từng vị trí nhân sự
                  </p>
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
                    Cấu Hình API Token & Đơn Vị Vận Chuyển (Poscake Carriers)
                  </h2>
                  <p className="text-xs text-gray-500">
                    Kết nối tự động đẩy đơn sang SPX, GHN, GHTK, Viettel Post, J&T Express
                  </p>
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

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-gray-400 block mb-0.5">API Token / Secret Key</label>
                          <input
                            type="password"
                            defaultValue={carrier.token}
                            className="w-full px-2 py-1 text-xs border border-gray-200 rounded-lg bg-gray-50"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-400 block mb-0.5">Môi trường</label>
                          <select className="w-full px-2 py-1 text-xs border border-gray-200 rounded-lg bg-white font-medium">
                            <option value="prod">Production (Môi trường thực tế)</option>
                            <option value="sandbox">Sandbox (Thử nghiệm)</option>
                          </select>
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
