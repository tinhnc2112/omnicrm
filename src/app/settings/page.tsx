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
  Eye,
  EyeOff,
  MessageSquareText,
  Edit,
  Search,
  Zap,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCrmStore } from "@/stores/useCrmStore";
import { ConnectChannelModal } from "@/components/modals/ConnectChannelModal";
import { CarrierConfigModal } from "@/components/modals/CarrierConfigModal";
import { ExchangeTokenModal } from "@/components/modals/ExchangeTokenModal";
import { CarrierProvider, QuickReply } from "@/types";

export default function SettingsPage() {
  const {
    channels,
    tags,
    quickReplies,
    fetchQuickReplies,
    addQuickReply,
    updateQuickReply,
    deleteQuickReply,
    isQuickReplyAutoSend,
    setIsQuickReplyAutoSend,
  } = useCrmStore();
  const [activeTab, setActiveTab] = useState<
    "META_DIRECT" | "PANCAKE_API" | "QUICK_REPLIES" | "CHANNELS" | "ROUTING" | "TAGS" | "RBAC" | "CARRIERS"
  >("META_DIRECT");
  const [saveSuccessMsg, setSaveSuccessMsg] = useState(false);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [isCarrierModalOpen, setIsCarrierModalOpen] = useState(false);
  const [isExchangeModalOpen, setIsExchangeModalOpen] = useState(false);
  const [selectedCarrierToConfig, setSelectedCarrierToConfig] = useState<CarrierProvider>("GHN");
  const [copiedFbWebhook, setCopiedFbWebhook] = useState(false);
  const [isExtensionDetected, setIsExtensionDetected] = useState(false);
  const [copiedExtensionPath, setCopiedExtensionPath] = useState(false);

  // Quick Replies (Hỗ trợ trả lời kiểu Pancake) State
  const [quickReplySearch, setQuickReplySearch] = useState("");
  const [selectedTopicFilter, setSelectedTopicFilter] = useState<string>("ALL");
  const [isQuickReplyModalOpen, setIsQuickReplyModalOpen] = useState(false);
  const [editingReply, setEditingReply] = useState<QuickReply | null>(null);
  const [formShortcut, setFormShortcut] = useState("");
  const [formContent, setFormContent] = useState("");
  const [formTopic, setFormTopic] = useState("Báo giá");
  const [suggestSlashEnabled, setSuggestSlashEnabled] = useState(true);

  const openAddReplyModal = () => {
    setEditingReply(null);
    setFormShortcut("");
    setFormContent("");
    setFormTopic("Báo giá");
    setIsQuickReplyModalOpen(true);
  };

  const openEditReplyModal = (reply: QuickReply) => {
    setEditingReply(reply);
    setFormShortcut(reply.shortcut);
    setFormContent(reply.content);
    setFormTopic(reply.topic || "Báo giá");
    setIsQuickReplyModalOpen(true);
  };

  const handleSaveQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formShortcut.trim() || !formContent.trim()) {
      alert("Vui lòng nhập ký tự tắt và nội dung tin nhắn!");
      return;
    }
    const cleanShortcut = formShortcut.trim().replace(/^\//, "");
    if (editingReply) {
      await updateQuickReply({
        ...editingReply,
        shortcut: cleanShortcut,
        content: formContent.trim(),
        topic: formTopic.trim() || undefined,
      });
    } else {
      await addQuickReply({
        shortcut: cleanShortcut,
        content: formContent.trim(),
        topic: formTopic.trim() || undefined,
      });
    }
    setIsQuickReplyModalOpen(false);
  };

  const handleDeleteQuickReply = async (id: string, shortcut: string) => {
    if (confirm(`Bạn có chắc chắn muốn xóa mẫu trả lời "/${shortcut}"?`)) {
      await deleteQuickReply(id);
    }
  };

  const checkExtension = () => {
    if (typeof window !== "undefined") {
      window.postMessage({ type: "CHECK_EXTENSION_VERSION" }, "*");
    }
  };

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (e.source !== window || !e.data) return;
      if (e.data.type === "EXTENSION_LOADED" || e.data.type === "EXTENSION_VERSION") {
        setIsExtensionDetected(true);
      }
    };
    window.addEventListener("message", handler);
    checkExtension();
    const t = setInterval(checkExtension, 3000);
    return () => {
      window.removeEventListener("message", handler);
      clearInterval(t);
    };
  }, []);

  // Meta Direct Token & Multi-Page State
  const [fbPageToken, setFbPageToken] = useState("");
  const [isTestingFb, setIsTestingFb] = useState(false);
  const [connectedPages, setConnectedPages] = useState<any[]>([]);
  const [showAddPageForm, setShowAddPageForm] = useState(false);
  const [showNewPageToken, setShowNewPageToken] = useState(false);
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
  const [isEditingWebhook, setIsEditingWebhook] = useState(false);
  const [showVerifyToken, setShowVerifyToken] = useState(false);
  const [savedWebhookSuccess, setSavedWebhookSuccess] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  // Facebook Cookie (Giải mã Global UID trang cá nhân như Pancake v2)
  const [fbCookie, setFbCookie] = useState("");
  const [showFbCookie, setShowFbCookie] = useState(false);
  const [isTestingFbCookie, setIsTestingFbCookie] = useState(false);
  const [isEditingCookie, setIsEditingCookie] = useState(false);
  const [fbCookieStatus, setFbCookieStatus] = useState<{
    hasCookie: boolean;
    adminName?: string | null;
    adminUid?: string | null;
    updatedAt?: string | null;
  }>({ hasCookie: false });
  const [fbCookieMsg, setFbCookieMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchCookieStatus = () => {
    fetch("/api/facebook/test-cookie")
      .then((res) => res.json())
      .then((data) => {
        if (data.ok) {
          setFbCookieStatus({
            hasCookie: data.hasCookie,
            adminName: data.adminName,
            adminUid: data.adminUid,
            updatedAt: data.updatedAt,
          });
        }
      })
      .catch((e) => console.log("Lỗi tải cookie status:", e));
  };

  const handleSaveFbCookie = async () => {
    if (!fbCookie.trim()) return;
    setIsTestingFbCookie(true);
    setFbCookieMsg(null);
    try {
      const res = await fetch("/api/facebook/test-cookie", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookie: fbCookie.trim() }),
      });
      const data = await res.json();
      if (data.ok) {
        setFbCookieMsg({ type: "success", text: data.message });
        setFbCookie("");
        setIsEditingCookie(false);
        fetchCookieStatus();
      } else {
        setFbCookieMsg({ type: "error", text: data.error || "Cookie không hợp lệ" });
      }
    } catch (e: any) {
      setFbCookieMsg({ type: "error", text: e.message || "Lỗi lưu cookie" });
    } finally {
      setIsTestingFbCookie(false);
    }
  };

  const fetchConfig = () => {
    fetch("/api/facebook/config")
      .then((res) => res.json())
      .then((data) => {
        if (data.verifyToken) setCustomVerifyToken(data.verifyToken);
        if (data.publicDomain) setPublicDomain(data.publicDomain);
        // Bảo mật: Không gán Page Access Token thô vào ô nhập để tránh lộ dữ liệu nhạy cảm
        if (data.connectedPages) {
          setConnectedPages(data.connectedPages);
          // Nếu chưa có trang nào kết nối thì mới mở form thêm trang
          if (data.connectedPages.length === 0) {
            setShowAddPageForm(true);
          }
        }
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
    fetchCookieStatus();
    fetchQuickReplies();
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
          pageId: fbConnectSuccess?.id,
          pageName: fbConnectSuccess?.name,
          pageAvatar: fbConnectSuccess?.avatar,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setIsEditingWebhook(false);
        setShowVerifyToken(false);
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
    setIsEditingWebhook(false);
    setShowVerifyToken(false);
    setShowAddPageForm(false);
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
        setFbPageToken(""); // Xóa token thô để bảo mật tuyệt đối
        setShowAddPageForm(false); // Ẩn form kết nối sau khi lưu thành công
        setShowNewPageToken(false);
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
              onClick={() => setActiveTab("QUICK_REPLIES")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center justify-between active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "QUICK_REPLIES"
                  ? "bg-zinc-900 text-white font-semibold"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <div className="flex items-center space-x-2">
                <MessageSquareText className="w-4 h-4 text-blue-500" />
                <span>Hỗ trợ trả lời</span>
              </div>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                  activeTab === "QUICK_REPLIES"
                    ? "bg-white/20 text-white"
                    : "bg-blue-100 text-blue-800"
                }`}
              >
                {quickReplies.length}
              </span>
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
                <div className="p-4 rounded-xl bg-zinc-50/80 border border-zinc-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="font-semibold text-xs text-zinc-900">
                        Cấu hình Webhook & Verify Token
                      </span>
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Đã lưu bảo mật</span>
                      </span>
                    </div>

                    {!isEditingWebhook ? (
                      <button
                        onClick={() => setIsEditingWebhook(true)}
                        className="px-3 py-1.5 bg-white hover:bg-zinc-100 active:scale-[0.98] text-zinc-700 rounded-lg text-xs font-semibold border border-zinc-200 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                      >
                        Chỉnh sửa cấu hình
                      </button>
                    ) : (
                      <div className="flex items-center space-x-2">
                        <button
                          onClick={() => {
                            setIsEditingWebhook(false);
                            setShowVerifyToken(false);
                          }}
                          className="px-3 py-1.5 bg-white hover:bg-zinc-100 active:scale-[0.98] text-zinc-600 rounded-lg text-xs font-medium border border-zinc-200 transition-all cursor-pointer"
                        >
                          Hủy / Ẩn
                        </button>
                        <button
                          onClick={handleSaveWebhookConfig}
                          className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold transition-all cursor-pointer shadow-xs"
                        >
                          Lưu & Ẩn cấu hình
                        </button>
                      </div>
                    )}
                  </div>

                  {savedWebhookSuccess && (
                    <div className="p-2.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold flex items-center space-x-2 animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                      <span>Đã lưu và ẩn thông tin cấu hình an toàn!</span>
                    </div>
                  )}

                  {!isEditingWebhook ? (
                    /* VIEW CHỈ ĐỌC / BẢO MẬT */
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 bg-white border border-zinc-200 rounded-lg space-y-1">
                        <span className="text-zinc-500 text-xs block">Tên miền công khai / Webhook Domain:</span>
                        <p className="font-mono text-xs text-zinc-800 font-medium truncate">
                          {publicDomain || "(Mặc định theo máy chủ localhost:3000)"}
                        </p>
                      </div>

                      <div className="p-3 bg-white border border-zinc-200 rounded-lg space-y-1">
                        <span className="text-zinc-500 text-xs block">Verify Token (Đã mã hóa):</span>
                        <div className="flex items-center justify-between">
                          <p className="font-mono text-xs text-zinc-800 font-medium tracking-wider">
                            {showVerifyToken ? customVerifyToken : "••••••••••••••••••••"}
                          </p>
                          <button
                            onClick={() => setShowVerifyToken(!showVerifyToken)}
                            className="p-1 text-zinc-500 hover:text-zinc-800 cursor-pointer flex items-center space-x-1 text-xs"
                            title={showVerifyToken ? "Ẩn Verify Token" : "Hiện Verify Token"}
                          >
                            {showVerifyToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            <span>{showVerifyToken ? "Ẩn" : "Hiện"}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* CHẾ ĐỘ CHỈNH SỬA */
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="text-zinc-600 block mb-1">
                          Tên miền công khai hoặc URL ngrok
                        </label>
                        <input
                          type="text"
                          value={publicDomain}
                          onChange={(e) => setPublicDomain(e.target.value)}
                          placeholder="VD: https://xxxx.ngrok-free.app hoặc domain của bạn"
                          className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs text-zinc-800 outline-hidden focus:border-zinc-400"
                        />
                      </div>

                      <div>
                        <label className="text-zinc-600 block mb-1">
                          Verify Token (Chuỗi mã trên Meta Developer)
                        </label>
                        <div className="relative">
                          <input
                            type={showVerifyToken ? "text" : "password"}
                            value={customVerifyToken}
                            onChange={(e) => setCustomVerifyToken(e.target.value)}
                            placeholder="Nhập chuỗi Verify Token..."
                            className="w-full p-2 pr-8 bg-white border border-zinc-200 rounded-lg text-xs font-mono text-zinc-900 outline-hidden focus:border-zinc-400"
                          />
                          <button
                            type="button"
                            onClick={() => setShowVerifyToken(!showVerifyToken)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                          >
                            {showVerifyToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Callback URL box */}
                  <div className="bg-white p-3 rounded-lg border border-zinc-200 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-500">
                        Callback URL hoàn chỉnh để dán vào Meta Developer:
                      </span>
                      <button
                        onClick={handleCopyFbWebhook}
                        className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer active:scale-[0.98] transition-all"
                      >
                        {copiedFbWebhook ? "✓ Đã sao chép URL!" : "Sao chép Callback URL"}
                      </button>
                    </div>
                    <div
                      suppressHydrationWarning
                      className="font-mono text-xs text-zinc-800 bg-zinc-50 p-2 rounded-md select-all border border-zinc-100"
                    >
                      {isMounted ? computedWebhookUrl : "http://localhost:3000/api/webhooks/facebook"}
                    </div>
                  </div>
                </div>

                {/* 2. DANH SÁCH CÁC FANPAGE ĐÃ KẾT NỐI */}
                <div className="p-4 border border-zinc-200/80 rounded-xl bg-white space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-xs text-zinc-900">
                        Danh sách Fanpage đang kết nối ({connectedPages.length} trang)
                      </h3>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Tất cả các trang này đang được đồng bộ tin nhắn tự động và bảo mật mã Token
                      </p>
                    </div>

                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => setIsExchangeModalOpen(true)}
                        className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 active:scale-[0.98] rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all cursor-pointer shadow-2xs"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                        <span>⚡ Đổi Token Vĩnh Viễn</span>
                      </button>

                      <button
                        onClick={() => setShowAddPageForm(!showAddPageForm)}
                        className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddPageForm ? "Ẩn form thêm" : "Kết nối thêm Fanpage"}</span>
                      </button>

                      <Link
                        href="/pages"
                        className="px-3 py-1.5 border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 rounded-lg text-xs font-semibold transition-all"
                      >
                        Gộp trang & Kho →
                      </Link>
                    </div>
                  </div>

                  {connectedPages.length === 0 ? (
                    <div className="p-6 bg-zinc-50 rounded-xl text-center text-xs text-zinc-500 space-y-1">
                      <p className="font-semibold text-zinc-700">Chưa có Fanpage nào được kết nối</p>
                      <p className="text-zinc-400">Bấm &quot;Kết nối thêm Fanpage&quot; để dán Page Access Token của trang đầu tiên.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {connectedPages.map((page) => (
                        <div
                          key={page.pageId}
                          className="p-3 bg-zinc-50/70 border border-zinc-200/80 rounded-xl flex items-center justify-between"
                        >
                          <div className="flex items-center space-x-3 overflow-hidden">
                            {page.pageAvatar ? (
                              <img
                                src={page.pageAvatar}
                                alt={page.pageName}
                                className="w-9 h-9 rounded-full object-cover shrink-0 bg-zinc-200"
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
                              <p className="text-xs text-zinc-500 font-mono tabular-nums">
                                ID: {page.pageId}
                              </p>
                              <div className="flex items-center space-x-1 mt-0.5">
                                <span className="inline-flex items-center space-x-1 text-xs text-zinc-500">
                                  <Lock className="w-3 h-3 text-zinc-400" />
                                  <span>Token đã mã hóa</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0">
                            <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                              Đang kết nối
                            </span>
                            <button
                              onClick={() => handleRemovePage(page.pageId)}
                              title="Ngắt kết nối trang này"
                              className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg active:scale-[0.98] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. KẾT NỐI THÊM FANPAGE MỚI (CHỈ HIỂN THỊ KHI BẤM THÊM TRANG HOẶC CHƯA CÓ TRANG) */}
                {showAddPageForm && (
                  <div className="p-4 border border-zinc-200/80 rounded-xl bg-white space-y-3 animate-in fade-in shadow-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="font-semibold text-xs text-zinc-900 block">
                          + Kết nối Fanpage mới (Nhập Page Access Token)
                        </label>
                        <span className="text-xs text-zinc-500">
                          Mã token sẽ được kiểm tra với Meta Graph API và mã hóa bảo mật tự động sau khi lưu
                        </span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <a
                          href="https://developers.facebook.com/tools/explorer/"
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 hover:underline flex items-center space-x-1 font-medium"
                        >
                          <span>Mở Graph API Explorer</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        {connectedPages.length > 0 && (
                          <button
                            onClick={() => {
                              setShowAddPageForm(false);
                              setFbPageToken("");
                              setFbError(null);
                            }}
                            className="px-2 py-1 text-xs text-zinc-400 hover:text-zinc-700 rounded cursor-pointer"
                          >
                            ✕ Đóng
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="relative">
                      <textarea
                        rows={2}
                        value={fbPageToken}
                        onChange={(e) => setFbPageToken(e.target.value)}
                        placeholder="Dán mã Page Access Token (bắt đầu bằng EAAU... hoặc EAAK...) tại đây..."
                        className={`w-full p-2.5 pr-8 border border-zinc-200 rounded-lg text-xs font-mono bg-zinc-50 focus:bg-white outline-hidden focus:border-zinc-400 ${
                          !showNewPageToken && fbPageToken ? "blur-[3px] select-none hover:blur-none transition-all" : ""
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPageToken(!showNewPageToken)}
                        className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-700"
                        title={showNewPageToken ? "Ẩn mã Token" : "Hiện rõ Token"}
                      >
                        {showNewPageToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>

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

                    <div className="flex items-center justify-end space-x-2 pt-1">
                      {connectedPages.length > 0 && (
                        <button
                          onClick={() => {
                            setShowAddPageForm(false);
                            setFbPageToken("");
                          }}
                          className="px-3 py-2 text-xs text-zinc-600 hover:bg-zinc-100 rounded-lg font-medium cursor-pointer"
                        >
                          Hủy bỏ
                        </button>
                      )}
                      <button
                        onClick={handleTestMetaDirect}
                        disabled={isTestingFb || !fbPageToken.trim()}
                        className={`px-4 py-2 font-semibold text-xs rounded-lg shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                          fbPageToken.trim() && !isTestingFb
                            ? "bg-zinc-900 hover:bg-zinc-800 text-white"
                            : "bg-zinc-100 text-zinc-400 cursor-not-allowed"
                        }`}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isTestingFb ? "animate-spin" : ""}`} />
                        <span>{isTestingFb ? "Đang xác thực với Meta..." : "Kiểm tra Token & Kết Nối Page"}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 4. CẤU HÌNH COOKIE FACEBOOK - MỞ TRANG CÁ NHÂN NHƯ PANCAKE V2 */}
                <div className="p-4 border border-zinc-200/80 rounded-xl bg-white space-y-3.5 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="font-semibold text-xs text-zinc-900">
                          Cookie Facebook Quản Trị (Mở Trang cá nhân như Pancake v2)
                        </h3>
                        {fbCookieStatus.hasCookie ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            ✓ Đang kết nối
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            Chưa cấu hình
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Dùng để tự động giải mã Global UID và mở trực tiếp tường cá nhân Facebook của khách (không cần cài Extension).
                      </p>
                    </div>

                    {fbCookieStatus.hasCookie && !isEditingCookie && (
                      <button
                        onClick={() => setIsEditingCookie(true)}
                        className="px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200/80 rounded-lg active:scale-[0.98] transition-all cursor-pointer shrink-0"
                      >
                        Cập nhật Cookie mới
                      </button>
                    )}
                  </div>

                  {fbCookieStatus.hasCookie && !isEditingCookie ? (
                    <div className="p-3 bg-zinc-50 border border-zinc-200/80 rounded-xl flex items-center justify-between">
                      <div className="flex items-center space-x-3 overflow-hidden">
                        <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {fbCookieStatus.adminName ? fbCookieStatus.adminName.charAt(0) : "FB"}
                        </div>
                        <div className="truncate">
                          <h4 className="text-xs font-semibold text-zinc-900 truncate">
                            {fbCookieStatus.adminName || "Tài khoản Facebook Quản Trị"}
                          </h4>
                          <p className="text-xs text-zinc-500 font-mono tabular-nums">
                            Admin UID: {fbCookieStatus.adminUid || "Đã lưu"}
                          </p>
                          <span className="text-[11px] text-emerald-600 font-medium">
                            ✓ Đã sẵn sàng tự động mở trang cá nhân của mọi khách hàng
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <span className="text-xs font-mono text-zinc-400 bg-white px-2 py-1 rounded border border-zinc-200">
                          ••••••••••••••••
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <div className="relative">
                        <textarea
                          rows={3}
                          value={fbCookie}
                          onChange={(e) => setFbCookie(e.target.value)}
                          placeholder="Dán chuỗi Cookie từ trình duyệt vào đây (chứa c_user=...; xs=...;)..."
                          className={`w-full p-2.5 pr-8 border border-zinc-200 rounded-lg text-xs font-mono bg-zinc-50 focus:bg-white outline-hidden focus:border-zinc-400 ${
                            !showFbCookie && fbCookie ? "blur-[3px] select-none hover:blur-none transition-all" : ""
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowFbCookie(!showFbCookie)}
                          className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-700"
                          title={showFbCookie ? "Ẩn Cookie" : "Hiện rõ Cookie"}
                        >
                          {showFbCookie ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      <div className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-xl text-xs text-blue-900 space-y-2">
                        <p className="font-semibold text-blue-900 flex items-center space-x-1.5">
                          <span>💡 Hướng dẫn lấy Cookie chuẩn 100% (Tab Network):</span>
                        </p>
                        <p className="text-zinc-600 leading-relaxed text-[11px]">
                          <em>Lưu ý: Do Facebook đặt c_user và xs ở chế độ bảo mật cao (HttpOnly), lệnh Console sẽ bị Facebook ẩn đi. Anh lấy qua tab Network cực kỳ nhanh theo 4 bước sau:</em>
                        </p>
                        <ol className="list-decimal list-inside text-blue-800 space-y-1 pl-1 leading-relaxed">
                          <li>Mở tab Facebook (<code className="bg-white/80 px-1 py-0.5 rounded font-mono text-[11px]">facebook.com</code>) trên trình duyệt.</li>
                          <li>Bấm phím <strong>F12</strong> (hoặc chuột phải chọn <em>Kiểm tra / Inspect</em>) → bấm vào tab <strong>Network</strong> (Mạng).</li>
                          <li>Bấm <strong>F5</strong> để tải lại trang Facebook một lần.</li>
                          <li>Bấm vào dòng đầu tiên (tên là <code className="bg-white/80 px-1 py-0.5 rounded font-mono text-[11px]">www.facebook.com</code>) → ở khung bên phải chọn tab <strong>Headers</strong> → cuộn xuống mục <strong>Request Headers</strong> → tìm dòng <strong>Cookie:</strong> → chuột phải chọn <strong>Copy value</strong> (hoặc bôi đen toàn bộ).</li>
                        </ol>
                        <p className="text-zinc-500 text-[11px] pt-1 border-t border-blue-200/60">
                          (Hệ thống cũng tự động hỗ trợ nếu anh dán mã JSON export từ tiện ích Cookie-Editor / J2TEAM Security).
                        </p>
                      </div>

                      {fbCookieMsg && (
                        <div
                          className={`p-2.5 border rounded-lg text-xs font-medium flex items-center space-x-1.5 ${
                            fbCookieMsg.type === "success"
                              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                              : "bg-rose-50 border-rose-200 text-rose-800"
                          }`}
                        >
                          {fbCookieMsg.type === "success" ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                          )}
                          <span>{fbCookieMsg.text}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-end space-x-2 pt-1">
                        {isEditingCookie && fbCookieStatus.hasCookie && (
                          <button
                            onClick={() => {
                              setIsEditingCookie(false);
                              setFbCookie("");
                              setFbCookieMsg(null);
                            }}
                            className="px-3 py-2 text-xs text-zinc-600 hover:bg-zinc-100 rounded-lg font-medium cursor-pointer"
                          >
                            Hủy bỏ
                          </button>
                        )}

                        <button
                          onClick={handleSaveFbCookie}
                          disabled={isTestingFbCookie || !fbCookie.trim()}
                          className={`px-4 py-2 font-semibold text-xs rounded-lg shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                            fbCookie.trim() && !isTestingFbCookie
                              ? "bg-zinc-900 hover:bg-zinc-800 text-white"
                              : "bg-zinc-100 text-zinc-400 cursor-not-allowed"
                          }`}
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isTestingFbCookie ? "animate-spin" : ""}`} />
                          <span>{isTestingFbCookie ? "Đang xác thực Cookie..." : "Lưu & Xác Thực Cookie"}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. TIỆN ÍCH FB CRM PROFILE HELPER (MỞ TRANG CÁ NHÂN NHƯ PANCAKE V2) */}
                <div className="p-4 border border-zinc-200/80 rounded-xl bg-white space-y-3.5 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="font-semibold text-xs text-zinc-900">
                          Tiện Ích Trình Duyệt: FB CRM Profile Helper (Phương án 1)
                        </h3>
                        {isExtensionDetected ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center space-x-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>✓ Đang hoạt động trên trình duyệt</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 flex items-center space-x-1">
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            <span>Chưa nạp vào trình duyệt</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Tiện ích mở rộng chạy trên Microsoft Edge / Google Chrome, cho phép click avatar mở thẳng Facebook cá nhân trong 0.5s y hệt Pancake v2.
                      </p>
                    </div>

                    <button
                      onClick={checkExtension}
                      className="px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200/80 rounded-lg active:scale-[0.98] transition-all cursor-pointer shrink-0 flex items-center space-x-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Kiểm tra lại</span>
                    </button>
                  </div>

                  <div className="bg-zinc-50 border border-zinc-200/80 rounded-lg p-3 text-xs space-y-2">
                    <div className="font-semibold text-zinc-800">
                      Hướng dẫn nạp tiện ích vào trình duyệt Edge / Chrome (Chỉ làm 1 lần duy nhất):
                    </div>
                    <ol className="list-decimal list-inside space-y-1.5 text-zinc-600 leading-relaxed">
                      <li>
                        Mở tab mới trên trình duyệt, gõ:{" "}
                        <code className="px-1.5 py-0.5 bg-zinc-200/80 text-zinc-800 rounded font-mono">edge://extensions</code>{" "}
                        (hoặc <code className="px-1.5 py-0.5 bg-zinc-200/80 text-zinc-800 rounded font-mono">chrome://extensions</code> nếu dùng Chrome).
                      </li>
                      <li>
                        Bật công tắc <strong>&quot;Chế độ dành cho nhà phát triển&quot; (Developer mode)</strong> ở góc trái màn hình.
                      </li>
                      <li>
                        Bấm nút <strong>&quot;Tải phần mở rộng đã giải nén&quot; (Load unpacked)</strong> và chọn thư mục tiện ích:
                      </li>
                    </ol>

                    <div className="flex items-center space-x-2 pt-1">
                      <input
                        type="text"
                        readOnly
                        value="C:\Users\tinhn\Desktop\FB CRM\extension"
                        className="flex-1 p-2 bg-white border border-zinc-200 rounded-lg text-xs font-mono text-zinc-800 select-all"
                      />
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText("C:\\Users\\tinhn\\Desktop\\FB CRM\\extension");
                          setCopiedExtensionPath(true);
                          setTimeout(() => setCopiedExtensionPath(false), 2000);
                        }}
                        className="px-3 py-2 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-semibold flex items-center space-x-1 shrink-0 cursor-pointer active:scale-[0.98] transition-all"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedExtensionPath ? "✓ Đã chép đường dẫn!" : "Sao chép đường dẫn"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: PANCAKE API GATEWAY */}
            {activeTab === "PANCAKE_API" && (
              <div className="space-y-4">
                <div className="border-b border-zinc-200 pb-2.5 flex items-center justify-between">
                  <div>
                    <h2 className="text-xs font-semibold text-zinc-900 flex items-center space-x-1.5">
                      <KeyRound className="w-4 h-4 text-zinc-900" />
                      <span>Cấu Hình Pancake Cloud Gateway (Pages, POS, CRM)</span>
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      (Tùy chọn) Chỉ cần nếu shop của bạn đang có sẵn tài khoản trả phí trên Pancake
                    </p>
                  </div>
                </div>

                <div className="p-4 border border-zinc-200/80 rounded-xl bg-white space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-zinc-900">Pancake Pages Token (Đã bảo mật)</h4>
                    <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      Đã lưu an toàn
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type="password"
                      value={pancakeConfig.pageAccessToken}
                      onChange={(e) =>
                        setPancakeConfig({ ...pancakeConfig, pageAccessToken: e.target.value })
                      }
                      className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 font-mono tracking-widest text-zinc-700"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB: HỖ TRỢ TRẢ LỜI (QUICK REPLIES - PANCAKE) */}
            {activeTab === "QUICK_REPLIES" && (
              <div className="space-y-5">
                {/* Header & Sub-nav */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3 border-b border-zinc-200/80 gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-zinc-900 flex items-center space-x-2">
                      <MessageSquareText className="w-4 h-4 text-blue-600" />
                      <span>Hỗ Trợ Trả Lời (Mẫu tin nhắn nhanh)</span>
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Cấu hình phím tắt nhanh (gõ <code className="bg-zinc-100 text-zinc-800 px-1 py-0.5 rounded font-mono font-bold">/</code> ở khung chat) chuẩn như giao diện Pancake
                    </p>
                  </div>

                  <div className="flex items-center space-x-2.5">
                    {/* Search box */}
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={quickReplySearch}
                        onChange={(e) => setQuickReplySearch(e.target.value)}
                        placeholder="Tìm phím tắt, nội dung..."
                        className="pl-8 pr-3 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs text-zinc-800 focus:outline-hidden focus:border-zinc-400 w-48 sm:w-56"
                      />
                      {quickReplySearch && (
                        <button
                          onClick={() => setQuickReplySearch("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Button thêm mẫu */}
                    <button
                      onClick={openAddReplyModal}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all shadow-xs cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm mẫu</span>
                    </button>
                  </div>
                </div>

                {/* Sub-tabs: Trả lời nhanh */}
                <div className="flex items-center space-x-4 border-b border-zinc-200 text-xs">
                  <button className="pb-2 font-bold text-blue-600 border-b-2 border-blue-600 flex items-center space-x-1.5">
                    <span>Trả lời nhanh</span>
                    <span className="bg-blue-100 text-blue-800 px-1.5 py-0.2 rounded-full text-[10px] font-bold">
                      {quickReplies.length}
                    </span>
                  </button>
                </div>

                {/* Grid 2 cột: Bảng tin nhắn + Bảng cấu hình & Chủ đề */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Cột trái (8/12): Danh sách mẫu trả lời */}
                  <div className="lg:col-span-8 space-y-3">
                    <div className="border border-zinc-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-zinc-50 border-b border-zinc-200 text-[11px] font-bold text-zinc-500 uppercase tracking-wider">
                          <tr>
                            <th className="py-2.5 px-3 text-center w-12">STT</th>
                            <th className="py-2.5 px-3 w-28">Ký tự tắt</th>
                            <th className="py-2.5 px-3">Tin nhắn</th>
                            <th className="py-2.5 px-3 w-28">Chủ đề</th>
                            <th className="py-2.5 px-3 text-right w-20">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                          {(() => {
                            const filtered = quickReplies.filter((qr) => {
                              const matchesSearch =
                                !quickReplySearch.trim() ||
                                qr.shortcut.toLowerCase().includes(quickReplySearch.toLowerCase().trim()) ||
                                qr.content.toLowerCase().includes(quickReplySearch.toLowerCase().trim()) ||
                                qr.topic?.toLowerCase().includes(quickReplySearch.toLowerCase().trim());
                              const matchesTopic =
                                selectedTopicFilter === "ALL" || qr.topic === selectedTopicFilter;
                              return matchesSearch && matchesTopic;
                            });

                            if (filtered.length === 0) {
                              return (
                                <tr>
                                  <td colSpan={5} className="py-8 text-center text-zinc-400 text-xs">
                                    Không tìm thấy mẫu trả lời nhanh nào.
                                  </td>
                                </tr>
                              );
                            }

                            return filtered.map((item, idx) => (
                              <tr key={item.id} className="hover:bg-zinc-50/70 transition-colors group">
                                <td className="py-2.5 px-3 text-center font-mono text-zinc-400 text-xs">
                                  {idx + 1}
                                </td>
                                <td className="py-2.5 px-3">
                                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-800 border border-zinc-200/80 group-hover:border-blue-300 group-hover:bg-blue-50 group-hover:text-blue-700 transition-colors inline-block">
                                    /{item.shortcut}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="text-zinc-800 leading-relaxed text-xs break-words max-h-24 overflow-y-auto">
                                    {item.content}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3">
                                  {item.topic ? (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/60 inline-block">
                                      {item.topic}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-zinc-400 italic">Chung</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <div className="flex items-center justify-end space-x-1.5 opacity-80 group-hover:opacity-100">
                                    <button
                                      onClick={() => openEditReplyModal(item)}
                                      className="p-1 text-zinc-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                                      title="Sửa mẫu"
                                    >
                                      <Edit className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteQuickReply(item.id, item.shortcut)}
                                      className="p-1 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                      title="Xóa mẫu"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ));
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Cột phải (4/12): Chức năng & công cụ + Chủ đề */}
                  <div className="lg:col-span-4 space-y-4">
                    {/* Hộp 1: Chức năng & công cụ */}
                    <div className="p-4 border border-zinc-200/80 rounded-xl bg-zinc-50/60 space-y-3.5">
                      <div className="flex items-center space-x-2 border-b border-zinc-200 pb-2">
                        <Zap className="w-4 h-4 text-amber-500" />
                        <h4 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                          Chức năng & công cụ
                        </h4>
                      </div>

                      <div className="space-y-3 text-xs">
                        {/* Toggle Gợi ý / */}
                        <label className="flex items-start space-x-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={suggestSlashEnabled}
                            onChange={(e) => setSuggestSlashEnabled(e.target.checked)}
                            className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                          />
                          <div>
                            <span className="font-semibold text-zinc-800 block">
                              Gợi ý mẫu trả lời nhanh khi nhập /
                            </span>
                            <span className="text-[11px] text-zinc-500 leading-tight block mt-0.5">
                              Tự động hiện danh sách gợi ý khi gõ ký tự / ở khung chat
                            </span>
                          </div>
                        </label>

                        {/* Toggle Gửi ngay */}
                        <label className="flex items-start space-x-2.5 cursor-pointer pt-2 border-t border-zinc-200/60">
                          <input
                            type="checkbox"
                            checked={isQuickReplyAutoSend}
                            onChange={(e) => setIsQuickReplyAutoSend(e.target.checked)}
                            className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                          />
                          <div>
                            <span className="font-semibold text-zinc-800 block">
                              Gửi ngay mẫu trả lời nhanh khi chọn
                            </span>
                            <span className="text-[11px] text-zinc-500 leading-tight block mt-0.5">
                              Khi click hoặc nhấn Enter chọn mẫu, tin nhắn sẽ gửi đi ngay lập tức
                            </span>
                          </div>
                        </label>
                      </div>
                    </div>

                    {/* Hộp 2: Chủ đề câu trả lời nhanh */}
                    <div className="p-4 border border-zinc-200/80 rounded-xl bg-white space-y-3">
                      <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                        <h4 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                          Chủ đề câu trả lời nhanh
                        </h4>
                        <span className="text-[10px] text-zinc-400 font-medium">Lọc theo thẻ</span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => setSelectedTopicFilter("ALL")}
                          className={`text-xs px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                            selectedTopicFilter === "ALL"
                              ? "bg-zinc-900 text-white font-semibold shadow-2xs"
                              : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                          }`}
                        >
                          Tất cả ({quickReplies.length})
                        </button>
                        {Array.from(
                          new Set(quickReplies.map((r) => r.topic).filter(Boolean) as string[])
                        ).map((topic) => {
                          const count = quickReplies.filter((r) => r.topic === topic).length;
                          const isSelected = selectedTopicFilter === topic;
                          return (
                            <button
                              key={topic}
                              onClick={() => setSelectedTopicFilter(isSelected ? "ALL" : topic)}
                              className={`text-xs px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                                isSelected
                                  ? "bg-blue-600 text-white font-semibold shadow-2xs"
                                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                              }`}
                            >
                              {topic} ({count})
                            </button>
                          );
                        })}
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
      {/* Modal Thêm / Sửa Mẫu Trả Lời Nhanh */}
      {isQuickReplyModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl border border-zinc-200 w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/50">
              <div className="flex items-center space-x-2">
                <MessageSquareText className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-sm text-zinc-900">
                  {editingReply ? "Chỉnh sửa mẫu trả lời nhanh" : "Thêm mẫu trả lời nhanh mới"}
                </h3>
              </div>
              <button
                onClick={() => setIsQuickReplyModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 p-1 rounded-lg hover:bg-zinc-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveQuickReply} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Ký tự tắt <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono font-bold text-zinc-400 text-xs">
                      /
                    </span>
                    <input
                      type="text"
                      required
                      value={formShortcut}
                      onChange={(e) => setFormShortcut(e.target.value.replace(/^\//, ""))}
                      placeholder="Ví dụ: km, g, dc..."
                      className="w-full pl-6 pr-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs font-mono font-semibold text-zinc-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Chủ đề phân loại
                  </label>
                  <input
                    type="text"
                    list="reply-topics"
                    value={formTopic}
                    onChange={(e) => setFormTopic(e.target.value)}
                    placeholder="Báo giá, Khuyến mãi..."
                    className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs text-zinc-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                  <datalist id="reply-topics">
                    <option value="Báo giá" />
                    <option value="Khuyến mãi" />
                    <option value="Giao hàng" />
                    <option value="Xin thông tin" />
                    <option value="Chào hỏi" />
                    <option value="Chăm sóc" />
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nội dung tin nhắn <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={5}
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  placeholder="Nhập nội dung mẫu trả lời gửi cho khách..."
                  className="w-full p-3 bg-white border border-zinc-300 rounded-lg text-xs text-zinc-900 leading-relaxed focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none"
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Mẹo: Kẹp giữa dấu <code className="bg-zinc-100 px-1 py-0.5 rounded font-mono">*in đậm*</code>, hoặc dấu <code className="bg-zinc-100 px-1 py-0.5 rounded font-mono">^in nghiêng^</code> để định dạng như Pancake.
                </p>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setIsQuickReplyModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100 rounded-lg cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-semibold rounded-lg shadow-xs cursor-pointer transition-all"
                >
                  {editingReply ? "Cập nhật mẫu" : "Lưu mẫu tin"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConnectChannelModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
      />

      <CarrierConfigModal
        isOpen={isCarrierModalOpen}
        onClose={() => setIsCarrierModalOpen(false)}
        carrierCode={selectedCarrierToConfig}
      />

      <ExchangeTokenModal
        isOpen={isExchangeModalOpen}
        onClose={() => setIsExchangeModalOpen(false)}
        onSuccess={() => fetchConfig()}
      />
    </>
  );
}
