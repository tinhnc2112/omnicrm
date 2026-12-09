"use client";

import React, { useState, useEffect } from "react";
import {
  Settings,
  Layers,
  LogOut,
  Users2,
  Tag as TagIcon,
  ShieldCheck,
  Truck,
  Check,
  ChevronRight,
  Plus,
  Radio,
  Save,
  CheckCircle2,
  SlidersHorizontal,
  Copy,
  RefreshCw,
  AlertCircle,
  HelpCircle,
  Globe,
  Trash2,
  Eye,
  EyeOff,
  MessageSquareText,
  Megaphone,
  Edit,
  Search,
  Zap,
  Printer,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { CarrierConfigModal } from "@/components/modals/CarrierConfigModal";
import { CarrierProvider, QuickReply, Tag } from "@/types";
import { buildFacebookWebhookUrl } from "@/lib/facebookWebhookUrl";
import { TAG_COLOR_OPTIONS, tagColorClasses } from "@/lib/tagColors";

export default function SettingsPage() {
  const { channels, tags, fetchTags, addTag, updateTag, deleteTag, quickReplies, fetchQuickReplies, addQuickReply, updateQuickReply, deleteQuickReply, isQuickReplyAutoSend, setIsQuickReplyAutoSend } = useCrmStore(
    useShallow((s) => ({ channels: s.channels, tags: s.tags, fetchTags: s.fetchTags, addTag: s.addTag, updateTag: s.updateTag, deleteTag: s.deleteTag, quickReplies: s.quickReplies, fetchQuickReplies: s.fetchQuickReplies, addQuickReply: s.addQuickReply, updateQuickReply: s.updateQuickReply, deleteQuickReply: s.deleteQuickReply, isQuickReplyAutoSend: s.isQuickReplyAutoSend, setIsQuickReplyAutoSend: s.setIsQuickReplyAutoSend }))
  );
  const router = useRouter();

  // Dang xuat — topbar desktop da an tren dien thoai tu man 2 nen nut
  // Dang xuat nam o day (chi hien tren mobile).
  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* bo qua - van day ve trang dang nhap */
    }
    router.push("/login");
    router.refresh();
  }
  const [activeTab, setActiveTab] = useState<
    "META_DIRECT" | "QUICK_REPLIES" | "ROUTING" | "TAGS" | "RBAC" | "CARRIERS"
  >("META_DIRECT");
  const [saveSuccessMsg, setSaveSuccessMsg] = useState(false);
  const [isCarrierModalOpen, setIsCarrierModalOpen] = useState(false);
  const [selectedCarrierToConfig, setSelectedCarrierToConfig] = useState<CarrierProvider>("GHN");
  const [spxStatus, setSpxStatus] = useState<{ configured: boolean; maskedUserCode: string } | null>(null);

  // Mau in van don SPX (nhan giao hang, lay tu Pancake) — xem/sua o tab Doi tac van chuyen.
  const [labelTemplate, setLabelTemplate] = useState("");
  const [labelTemplateIsDefault, setLabelTemplateIsDefault] = useState(true);
  const [isLabelEditorOpen, setIsLabelEditorOpen] = useState(false);
  const [labelEditorText, setLabelEditorText] = useState("");
  const [labelSaving, setLabelSaving] = useState(false);
  const [labelMsg, setLabelMsg] = useState("");
  const [isLabelPreviewOpen, setIsLabelPreviewOpen] = useState(false);
  const [labelPreviewHtml, setLabelPreviewHtml] = useState("");
  const [labelPreviewLoading, setLabelPreviewLoading] = useState(false);
  const [labelAddress, setLabelAddress] = useState("Thất Hùng, Kinh Môn, Hải Dương");
  const [labelAddressSaving, setLabelAddressSaving] = useState(false);

  const loadLabelTemplate = async (): Promise<string> => {
    try {
      const r = await fetch("/api/settings/spx-label-template");
      const j = await r.json();
      if (j?.success) {
        setLabelTemplate(j.html || "");
        setLabelTemplateIsDefault(!!j.isDefault);
        if (typeof j.labelAddress === "string" && j.labelAddress.trim()) {
          setLabelAddress(j.labelAddress);
        }
        return j.html || "";
      }
    } catch {}
    return labelTemplate;
  };

  const saveLabelAddress = async () => {
    setLabelAddressSaving(true);
    setLabelMsg("");
    try {
      const r = await fetch("/api/settings/spx-label-template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ labelAddress }),
      });
      const j = await r.json();
      if (!j.success) throw new Error(j.error || "Không lưu được địa chỉ in trên nhãn.");
      setLabelAddress(j.labelAddress || labelAddress);
      setLabelMsg("Đã lưu địa chỉ in trên nhãn.");
    } catch (e: any) {
      setLabelMsg(e?.message || "Không lưu được địa chỉ in trên nhãn.");
    } finally {
      setLabelAddressSaving(false);
    }
  };

  const openLabelEditor = async () => {
    const html = await loadLabelTemplate();
    setLabelEditorText(html);
    setLabelMsg("");
    setIsLabelEditorOpen(true);
  };

  const openLabelPreview = async () => {
    setLabelPreviewLoading(true);
    setLabelPreviewHtml("");
    setIsLabelPreviewOpen(true);
    try {
      const r = await fetch("/api/orders/sample/spx-label");
      const j = await r.json();
      if (!j.success) throw new Error(j.error || "Không tạo được bản xem trước.");
      setLabelPreviewHtml(j.html || "");
    } catch (e: any) {
      setLabelPreviewHtml("");
      setLabelMsg(e?.message || "Không tạo được bản xem trước.");
    } finally {
      setLabelPreviewLoading(false);
    }
  };

  const saveLabelTemplate = async () => {
    setLabelSaving(true);
    setLabelMsg("");
    try {
      const r = await fetch("/api/settings/spx-label-template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: labelEditorText }),
      });
      const j = await r.json();
      if (!j.success) throw new Error(j.error || "Không lưu được mẫu in.");
      setLabelTemplate(labelEditorText);
      setLabelTemplateIsDefault(false);
      setLabelMsg("Đã lưu mẫu in vận đơn SPX.");
      setIsLabelEditorOpen(false);
    } catch (e: any) {
      setLabelMsg(e?.message || "Không lưu được mẫu in.");
    } finally {
      setLabelSaving(false);
    }
  };

  const restoreDefaultLabelTemplate = async () => {
    if (!confirm("Khôi phục mẫu in vận đơn SPX về bản mặc định (lấy từ Pancake)?")) return;
    setLabelSaving(true);
    setLabelMsg("");
    try {
      const r = await fetch("/api/settings/spx-label-template", { method: "DELETE" });
      const j = await r.json();
      if (!j.success) throw new Error(j.error || "Không khôi phục được mẫu mặc định.");
      setLabelTemplate(j.html || "");
      setLabelTemplateIsDefault(true);
      setLabelEditorText(j.html || "");
      setLabelMsg("Đã khôi phục mẫu mặc định.");
    } catch (e: any) {
      setLabelMsg(e?.message || "Không khôi phục được mẫu mặc định.");
    } finally {
      setLabelSaving(false);
    }
  };

  useEffect(() => {
    // L10 (dot Vercel 04/12): route /api/carriers khong ton tai (404) —
    // doc trang thai SPX qua action "status" cua /api/spx (tra
    // publicSpxConfig(), cung dang { configured, maskedUserCode }).
    fetch("/api/spx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "status" }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (j?.data?.spx) setSpxStatus(j.data.spx);
      })
      .catch(() => {});
    loadLabelTemplate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [copiedFbWebhook, setCopiedFbWebhook] = useState(false);
  const [isExtensionDetected, setIsExtensionDetected] = useState(false);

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

  // Quản lý thẻ Tag (thẻ hội thoại) State
  const [isTagModalOpen, setIsTagModalOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<Tag | null>(null);
  const [formTagName, setFormTagName] = useState("");
  const [formTagColor, setFormTagColor] = useState(TAG_COLOR_OPTIONS[0].color);
  const [formTagError, setFormTagError] = useState("");
  const [deletingTag, setDeletingTag] = useState<Tag | null>(null);

  const openAddTagModal = () => {
    setEditingTag(null);
    setFormTagName("");
    setFormTagColor(TAG_COLOR_OPTIONS[0].color);
    setFormTagError("");
    setIsTagModalOpen(true);
  };

  const openEditTagModal = (tag: Tag) => {
    setEditingTag(tag);
    setFormTagName(tag.name);
    setFormTagColor(tag.color);
    setFormTagError("");
    setIsTagModalOpen(true);
  };

  const handleSaveTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTagName.trim()) {
      setFormTagError("Vui lòng nhập tên thẻ!");
      return;
    }
    const res = editingTag
      ? await updateTag({ id: editingTag.id, name: formTagName.trim(), color: formTagColor })
      : await addTag({ name: formTagName.trim(), color: formTagColor });
    if (!res.ok) {
      setFormTagError(res.error || "Không lưu được thẻ");
      return;
    }
    setIsTagModalOpen(false);
  };

  const handleConfirmDeleteTag = async () => {
    if (!deletingTag) return;
    await deleteTag(deletingTag.id);
    setDeletingTag(null);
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

  // ID trang cũ chỉ để giữ nguyên payload khi lưu Webhook (không hiển thị ở Cài đặt nữa,
  // phần kết nối trang đã chuyển sang màn Gộp trang)
  const [legacyPageId, setLegacyPageId] = useState<string | undefined>(undefined);

  // Dynamic Webhook URL & Custom Verify Token State
  const [customVerifyToken, setCustomVerifyToken] = useState("");
  const [hasSavedVerifyToken, setHasSavedVerifyToken] = useState(false);
  const [publicDomain, setPublicDomain] = useState("");
  const [isEditingWebhook, setIsEditingWebhook] = useState(false);
  const [showVerifyToken, setShowVerifyToken] = useState(false);
  // App Secret (chi dung server-side de kiem chu ky webhook HMAC-SHA256;
  // khong bao gio hien lai gia tri da luu — chi bao "da luu" hay chua).
  const [appSecret, setAppSecret] = useState("");
  const [hasSavedAppSecret, setHasSavedAppSecret] = useState(false);
  const [showAppSecret, setShowAppSecret] = useState(false);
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
        if (data.hasVerifyToken) setHasSavedVerifyToken(true);
        if (data.hasAppSecret) setHasSavedAppSecret(true);
        if (data.publicDomain) setPublicDomain(data.publicDomain);
        // Bảo mật: Không gán Page Access Token thô vào ô nhập để tránh lộ dữ liệu nhạy cảm
        if (data.pageId) {
          setLegacyPageId(data.pageId);
        }
      })
      .catch((err) => console.log("Lỗi tải cấu hình:", err));
  };

  // Quang cao Facebook: user token write-only, khong bao gio nhan lai
  // gia tri da luu tu server (chi trang thai an toan).
  const [adsStatus, setAdsStatus] = useState<any>(null);
  const [adsUserToken, setAdsUserToken] = useState("");
  const [adsAccountIds, setAdsAccountIds] = useState("");
  const [adsBusy, setAdsBusy] = useState(false);
  const [adsMsg, setAdsMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchAdsStatus = () => {
    fetch("/api/facebook/ads-config")
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setAdsStatus(data.ads);
          if (Array.isArray(data.ads?.accountIds)) {
            setAdsAccountIds(data.ads.accountIds.join(", "));
          }
        }
      })
      .catch(() => {});
  };

  const handleSaveAds = async () => {
    if (!adsUserToken.trim() && !adsAccountIds.trim()) {
      setAdsMsg({ type: "error", text: "Nhập User Token hoặc Ad Account ID trước khi lưu." });
      return;
    }
    setAdsBusy(true);
    setAdsMsg(null);
    try {
      const res = await fetch("/api/facebook/ads-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          userToken: adsUserToken.trim(),
          accountIds: adsAccountIds.trim(),
        }),
      });
      const data = await res.json();
      if (data.ads) setAdsStatus(data.ads);
      if (data.success) {
        setAdsUserToken("");
        setAdsMsg({
          type: "success",
          text: data.warning || "Đã lưu cấu hình quảng cáo. Bấm Đồng bộ ở Hộp thư để lấy bình luận quảng cáo.",
        });
        fetchAdsStatus();
      } else {
        setAdsMsg({ type: "error", text: data.warning || data.error || "Chưa lưu được cấu hình quảng cáo." });
      }
    } catch (e: any) {
      setAdsMsg({ type: "error", text: e.message || "Lỗi lưu cấu hình quảng cáo." });
    } finally {
      setAdsBusy(false);
    }
  };

  const handleCheckAds = async () => {
    setAdsBusy(true);
    setAdsMsg(null);
    try {
      const res = await fetch("/api/facebook/ads-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check" }),
      });
      const data = await res.json();
      if (data.ads) setAdsStatus(data.ads);
      setAdsMsg({
        type: data.success ? "success" : "error",
        text: data.success
          ? data.warning || "Kết nối quảng cáo tốt: token có ads_read và đã có tài khoản quảng cáo."
          : data.warning || "Kết nối quảng cáo chưa sẵn sàng.",
      });
    } catch (e: any) {
      setAdsMsg({ type: "error", text: e.message || "Lỗi kiểm tra quảng cáo." });
    } finally {
      setAdsBusy(false);
    }
  };

  const handleSubscribeFeed = async () => {
    setAdsBusy(true);
    setAdsMsg(null);
    try {
      const res = await fetch("/api/facebook/ads-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "subscribe_feed" }),
      });
      const data = await res.json();
      const failed = (data.pages || []).filter((x: any) => !x.success);
      setAdsMsg({
        type: data.success ? "success" : "error",
        text: data.success
          ? "Đã đăng ký nhận bình luận (feed) cho các Trang, giữ nguyên tin nhắn Messenger."
          : `Chưa đăng ký được feed: ${failed.map((x: any) => x.error || x.pageName).join("; ") || "không có Trang nào"}. Bình luận vẫn về khi bấm Đồng bộ.`,
      });
    } catch (e: any) {
      setAdsMsg({ type: "error", text: e.message || "Lỗi đăng ký feed." });
    } finally {
      setAdsBusy(false);
    }
  };

  useEffect(() => {
    setIsMounted(true);
    fetchConfig();
    fetchCookieStatus();
    fetchAdsStatus();
    fetchQuickReplies();
  }, []);

  // Chi nhap ten mien (VD https://xxxx.ngrok-free.app); neu lo dan ca duong dan
  // webhook thi helper tu cat bo phan thua, khong nhan doi duong dan nua (loi 27/11).
  const computedWebhookUrl = isMounted
    ? buildFacebookWebhookUrl(publicDomain, window.location.origin)
    : "http://localhost:3000/api/webhooks/facebook";

  const handleSaveWebhookConfig = async () => {
    // Chi gui appSecret khi co gia tri moi nhap; o de trong = giu nguyen
    // gia tri da luu (route + saveFbWebhookConfig bo qua undefined).
    const newAppSecret = appSecret.trim();
    try {
      const res = await fetch("/api/facebook/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verifyToken: customVerifyToken,
          publicDomain: publicDomain,
          pageId: legacyPageId,
          ...(newAppSecret ? { appSecret: newAppSecret } : {}),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setIsEditingWebhook(false);
        setShowVerifyToken(false);
        setCustomVerifyToken("");
        setHasSavedVerifyToken(true);
        if (newAppSecret) {
          setAppSecret("");
          setShowAppSecret(false);
          setHasSavedAppSecret(true);
        }
        setSavedWebhookSuccess(true);
        setTimeout(() => setSavedWebhookSuccess(false), 3000);
      }
    } catch (e) {
      alert("Lỗi lưu cấu hình Webhook");
    }
  };

  // Xoa App Secret da luu (gui chuoi rong co chu dich — route hieu la xoa,
  // khac voi khong gui gi = giu nguyen). Dung de don gia tri test sau kiem
  // chung, hoac khi anh muon nhap lai tu dau.
  const handleClearAppSecret = async () => {
    try {
      const res = await fetch("/api/facebook/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appSecret: "" }),
      });
      const data = await res.json();
      if (data.success) {
        setAppSecret("");
        setShowAppSecret(false);
        setHasSavedAppSecret(false);
        setSavedWebhookSuccess(true);
        setTimeout(() => setSavedWebhookSuccess(false), 3000);
      }
    } catch (e) {
      alert("Lỗi xóa App Secret");
    }
  };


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



  return (
    <>
      <div className="min-h-[calc(100vh-56px)] bg-white p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-[17px] font-medium tracking-tight text-[#1D1D1F] flex items-center space-x-2">
              <Settings className="w-5 h-5 text-[#1D1D1F]" />
              <span>Cài Đặt Hệ Thống</span>
            </h1>
            <p className="text-[13px] text-[#6E6E73] mt-1">
              Verify Token, Webhook, phân quyền và cấu hình vận chuyển
            </p>
          </div>

          <button
            onClick={handleSave}
            className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium flex items-center space-x-2 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-none"
          >
            <Save className="w-4 h-4" />
            <span>Lưu tất cả cấu hình</span>
          </button>
        </div>

        {/* Hang "Khach hang" noi bat — tu 03/12 "Khach hang" roi khoi thanh
            tab duoi mobile (man 1 dot thiet ke lai mobile kieu Pancake)
            nhung KHONG bi bo: vao tu day, va tu menu hanh dong trong khung
            chat (man 2 se lam). Desktop van co Khach hang o nav tren. */}
        <Link
          href="/customers"
          className="flex items-center gap-3 p-4 rounded-[18px] border border-[#BFD9F5] bg-[#E8F1FC] hover:bg-[#DCEAFB] active:scale-[0.99] transition-colors cursor-pointer"
        >
          <span className="w-11 h-11 shrink-0 rounded-full bg-[#0071E3] text-white flex items-center justify-center">
            <Users2 className="w-5 h-5" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold text-[#1D1D1F]">Khách hàng</span>
            <span className="block text-[13px] text-[#515154] mt-0.5">
              Xem và quản lý danh sách khách hàng, SĐT và lịch sử mua hàng
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#0071E3] shrink-0" />
        </Link>

        <Link
          href="/quote-follow-up"
          className="flex items-center gap-3 p-4 rounded-[18px] border border-[#D2D2D7] bg-[#F5F5F7] hover:bg-[#E8E8ED] active:scale-[0.99] transition-colors cursor-pointer"
        >
          <span className="w-11 h-11 shrink-0 rounded-full bg-[#0071E3] text-white flex items-center justify-center">
            <Megaphone className="w-5 h-5" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold text-[#1D1D1F]">Chăm sóc khách đã nhận báo giá</span>
            <span className="block text-[13px] text-[#515154] mt-0.5">
              Xem danh sách chưa mua, chọn khách còn trong 24 giờ và xác nhận trước khi gửi
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#0071E3] shrink-0" />
        </Link>

        {/* Hang "Dang xuat" — chi hien tren dien thoai (man 2 an topbar
            desktop tren mobile nen chuyen nut Dang xuat xuong day). */}
        <button
          type="button"
          onClick={handleLogout}
          className="md:hidden w-full flex items-center gap-3 p-4 rounded-[18px] border border-[#F3C2C2] bg-[#FFF1F0] hover:bg-[#FFE1E0] active:scale-[0.99] transition-colors cursor-pointer"
        >
          <span className="w-11 h-11 shrink-0 rounded-full bg-[#F5222D] text-white flex items-center justify-center">
            <LogOut className="w-5 h-5" />
          </span>
          <span className="flex-1 min-w-0 text-left">
            <span className="block text-[15px] font-semibold text-[#F5222D]">Đăng xuất</span>
            <span className="block text-[13px] text-[#515154] mt-0.5">
              Thoát khỏi tài khoản quản trị trên thiết bị này
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#F5222D] shrink-0" />
        </button>

        {saveSuccessMsg && (
          <div className="p-3 bg-emerald-600 text-white rounded-[18px] text-[13px] font-medium flex items-center space-x-2 animate-in fade-in shadow-none">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>Cấu hình hệ thống đã được lưu thành công!</span>
          </div>
        )}

        {/* Tabs Layout */}
        <div className="bg-[#F5F5F7] rounded-[18px] shadow-none overflow-hidden flex flex-col md:flex-row min-h-[580px]">
          {/* Settings Left Navigation */}
          <div className="w-full md:w-60 border-b md:border-b-0 md:border-r border-[#D2D2D7]/80 p-3 space-y-1 bg-[#F5F5F7]/50">
            <button
              onClick={() => setActiveTab("META_DIRECT")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border border-transparent text-[13px] font-medium flex items-center justify-between active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "META_DIRECT"
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                  : "text-[#424245] hover:bg-[#F5F5F7]"
              }`}
            >
              <span>Facebook (Meta Direct)</span>
            </button>

            <button
              onClick={() => setActiveTab("QUICK_REPLIES")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border border-transparent text-[13px] font-medium flex items-center justify-between active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "QUICK_REPLIES"
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                  : "text-[#424245] hover:bg-[#F5F5F7]"
              }`}
            >
              <div className="flex items-center space-x-2">
                <MessageSquareText className="w-4 h-4 text-[#6E6E73]" />
                <span>Hỗ trợ trả lời</span>
              </div>
              <span
                className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${
                  activeTab === "QUICK_REPLIES"
                    ? "bg-[#F5F5F7] text-[#1D1D1F]"
                    : "bg-[#F5F5F7] text-blue-800"
                }`}
              >
                {quickReplies.length}
              </span>
            </button>


            <button
              onClick={() => setActiveTab("ROUTING")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border border-transparent text-[13px] font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "ROUTING"
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                  : "text-[#424245] hover:bg-[#F5F5F7]"
              }`}
            >
              <span>Chia hội thoại Sale</span>
            </button>

            <button
              onClick={() => setActiveTab("TAGS")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border border-transparent text-[13px] font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "TAGS"
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                  : "text-[#424245] hover:bg-[#F5F5F7]"
              }`}
            >
              <span>Quản lý thẻ Tag</span>
            </button>

            <button
              onClick={() => setActiveTab("RBAC")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border border-transparent text-[13px] font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "RBAC"
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                  : "text-[#424245] hover:bg-[#F5F5F7]"
              }`}
            >
              <span>Phân quyền (RBAC)</span>
            </button>

            <button
              onClick={() => setActiveTab("CARRIERS")}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border border-transparent text-[13px] font-medium flex items-center space-x-2 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                activeTab === "CARRIERS"
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                  : "text-[#424245] hover:bg-[#F5F5F7]"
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
                {/* 1. KHỐI TÙY CHỈNH WEBHOOK URL & VERIFY TOKEN */}
                <div className="p-4 rounded-[18px] bg-[#F5F5F7]/80 border border-[#D2D2D7]/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="font-medium text-xs text-[#1D1D1F]">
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
                        className="h-9 px-3.5 bg-white hover:bg-white active:scale-[0.98] text-[#424245] rounded-full text-[13px] font-medium border border-[#D2D2D7] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                      >
                        Chỉnh sửa cấu hình
                      </button>
                    ) : (
                      <div className="flex items-center space-x-2">
                        <button
                          onClick={() => {
                            setIsEditingWebhook(false);
                            setShowVerifyToken(false);
                            setAppSecret("");
                            setShowAppSecret(false);
                          }}
                          className="h-9 px-3.5 bg-white hover:bg-white active:scale-[0.98] text-[#515154] rounded-full text-[13px] font-medium border border-[#D2D2D7] transition-all cursor-pointer"
                        >
                          Hủy / Ẩn
                        </button>
                        <button
                          onClick={handleSaveWebhookConfig}
                          className="h-9 px-3.5 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium transition-all cursor-pointer shadow-none"
                        >
                          Lưu & Ẩn cấu hình
                        </button>
                      </div>
                    )}
                  </div>

                  {savedWebhookSuccess && (
                    <div className="p-2.5 bg-emerald-600 text-white rounded-lg text-xs font-medium flex items-center space-x-2 animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                      <span>Đã lưu và ẩn thông tin cấu hình an toàn!</span>
                    </div>
                  )}

                  {hasSavedAppSecret && (
                    <p className="text-xs text-[#6E6E73]">
                      App Secret:{" "}
                      <span className="text-emerald-700 font-medium">Đã lưu ✓</span>{" "}
                      — chỉ dùng để kiểm chữ ký webhook (HMAC), không hiện lại giá trị.
                    </p>
                  )}

                  {isEditingWebhook ? (
                    /* CHẾ ĐỘ CHỈNH SỬA */
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="text-[#515154] block mb-1">
                          Tên miền công khai hoặc URL ngrok
                        </label>
                        <input
                          type="text"
                          value={publicDomain}
                          onChange={(e) => setPublicDomain(e.target.value)}
                          placeholder="VD: https://xxxx.ngrok-free.app hoặc domain của bạn"
                          className="w-full p-2 bg-white border border-[#D2D2D7] rounded-lg text-xs text-[#1D1D1F] outline-hidden focus:border-zinc-400"
                        />
                        <p className="text-[#6E6E73] mt-1">Chỉ nhập tên miền — không dán cả đường dẫn webhook.</p>
                      </div>

                      <div>
                        <label className="text-[#515154] block mb-1">
                          Verify Token (Chuỗi mã trên Meta Developer)
                        </label>
                        <div className="relative">
                          <input
                            type={showVerifyToken ? "text" : "password"}
                            value={customVerifyToken}
                            onChange={(e) => setCustomVerifyToken(e.target.value)}
                            placeholder={hasSavedVerifyToken ? "Đã lưu — nhập mới để thay đổi" : "Nhập chuỗi Verify Token..."}
                            className="w-full p-2 pr-8 bg-white border border-[#D2D2D7] rounded-lg text-xs font-mono text-[#1D1D1F] outline-hidden focus:border-zinc-400"
                          />
                          <button
                            type="button"
                            onClick={() => setShowVerifyToken(!showVerifyToken)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#424245]"
                          >
                            {showVerifyToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="text-[#515154] block mb-1">
                          App Secret (Khóa bí mật ứng dụng trên Meta Developer)
                        </label>
                        <div className="relative">
                          <input
                            type={showAppSecret ? "text" : "password"}
                            value={appSecret}
                            onChange={(e) => setAppSecret(e.target.value)}
                            placeholder={hasSavedAppSecret ? "Đã lưu — nhập mới để thay đổi" : "Nhập App Secret..."}
                            className="w-full p-2 pr-8 bg-white border border-[#D2D2D7] rounded-lg text-xs font-mono text-[#1D1D1F] outline-hidden focus:border-zinc-400"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAppSecret(!showAppSecret)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#424245]"
                          >
                            {showAppSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <p className="text-[#6E6E73] mt-1">Chỉ dùng để kiểm chữ ký webhook (HMAC) — không bao giờ hiện lại giá trị đã lưu.</p>
                        {hasSavedAppSecret && (
                          <button
                            type="button"
                            onClick={handleClearAppSecret}
                            className="mt-1 text-[#B91C1C] hover:text-[#991B1B] font-medium cursor-pointer"
                          >
                            Xóa App Secret đã lưu
                          </button>
                        )}
                      </div>
                    </div>
                  ) : null}

                  {/* Callback URL box - chỉ hiện khi đang sửa, đã cài xong thì ẩn */}
                  {isEditingWebhook && (
                  <div className="bg-white p-3 rounded-lg border border-[#D2D2D7] space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6E6E73]">
                        Callback URL hoàn chỉnh để dán vào Meta Developer:
                      </span>
                      <button
                        onClick={handleCopyFbWebhook}
                        className="text-[#424245] hover:text-[#1D1D1F] font-medium cursor-pointer active:scale-[0.98] transition-all"
                      >
                        {copiedFbWebhook ? "✓ Đã sao chép URL!" : "Sao chép Callback URL"}
                      </button>
                    </div>
                    <div
                      suppressHydrationWarning
                      className="font-mono text-xs text-[#1D1D1F] bg-[#F5F5F7] p-2 rounded-md select-all border border-zinc-100"
                    >
                      {isMounted ? computedWebhookUrl : "http://localhost:3000/api/webhooks/facebook"}
                    </div>
                  </div>
                  )}
                </div>

                {/* QUANG CAO FACEBOOK - binh luan ads/dark post */}
                <div className="p-4 border border-[#D2D2D7]/80 rounded-[18px] bg-white space-y-3.5 shadow-none">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="text-[13px] font-medium text-[#1D1D1F]">
                          Quảng cáo Facebook (bình luận quảng cáo)
                        </h3>
                        {adsStatus?.configured ? (
                          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245] text-xs">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            Đã kết nối
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245] text-xs">
                            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                            Chưa cấu hình
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6E6E73] mt-0.5">
                        Cách ít thao tác nhất: Đổi Token lại một lần, tick quyền{" "}
                        <strong>ads_read</strong> — app tự lưu User Token và tự lấy tài
                        khoản quảng cáo. Hoặc nhập trực tiếp ở dưới. Bình luận quảng
                        cáo về Hộp thư khi anh bấm Đồng bộ.
                      </p>
                    </div>
                  </div>

                  {adsStatus && (
                    <div className="text-xs text-[#515154] space-y-1">
                      <p>
                        User Token:{" "}
                        {adsStatus.hasUserToken ? (
                          <span className="text-emerald-700 font-medium">
                            Đã lưu ✓{adsStatus.hasAdsRead ? " (có ads_read)" : ""}
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">Chưa có</span>
                        )}
                        {adsStatus.expiresAt
                          ? ` • hết hạn ${new Date(adsStatus.expiresAt).toLocaleDateString("vi-VN")}`
                          : ""}
                        {adsStatus.updatedAt
                          ? ` • cập nhật ${new Date(adsStatus.updatedAt).toLocaleString("vi-VN")}`
                          : ""}
                      </p>
                      {adsStatus.accounts?.length > 0 && (
                        <p>
                          Tài khoản quảng cáo:{" "}
                          {adsStatus.accounts
                            .map((a: any) => (a.name ? `${a.name} (${a.id})` : a.id))
                            .join(", ")}
                        </p>
                      )}
                      {adsStatus.warning && (
                        <p className="text-amber-700">{adsStatus.warning}</p>
                      )}
                      {adsStatus.lastSync && (
                        <p>
                          Đồng bộ quảng cáo gần nhất: {adsStatus.lastSync.adPosts ?? 0} bài
                          quảng cáo, {adsStatus.lastSync.newComments ?? 0} bình luận mới
                          {adsStatus.lastSync.at
                            ? ` (${new Date(adsStatus.lastSync.at).toLocaleString("vi-VN")})`
                            : ""}
                          .
                        </p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-[#515154] block mb-1">
                        User Token có quyền ads_read
                      </label>
                      <input
                        type="password"
                        value={adsUserToken}
                        onChange={(e) => setAdsUserToken(e.target.value)}
                        placeholder={
                          adsStatus?.hasUserToken
                            ? "Đã lưu — nhập mới để thay đổi"
                            : "Dán User Token (không phải Page Token)..."
                        }
                        className="w-full p-2 bg-white border border-[#D2D2D7] rounded-lg text-xs font-mono text-[#1D1D1F] outline-hidden focus:border-zinc-400"
                      />
                      <p className="text-[#6E6E73] mt-1">
                        Token chỉ lưu phía máy chủ, không hiện lại sau khi lưu.
                      </p>
                    </div>
                    <div>
                      <label className="text-[#515154] block mb-1">
                        Ad Account ID (nhiều tài khoản cách nhau dấu phẩy)
                      </label>
                      <input
                        type="text"
                        value={adsAccountIds}
                        onChange={(e) => setAdsAccountIds(e.target.value)}
                        placeholder="VD: 123456789, act_987654321"
                        className="w-full p-2 bg-white border border-[#D2D2D7] rounded-lg text-xs font-mono text-[#1D1D1F] outline-hidden focus:border-zinc-400"
                      />
                      <p className="text-[#6E6E73] mt-1">
                        Để trống khi lưu token mới: app tự lấy từ Meta.
                      </p>
                    </div>
                  </div>

                  {adsMsg && (
                    <p className={`text-xs ${adsMsg.type === "success" ? "text-emerald-700" : "text-[#B91C1C]"}`}>
                      {adsMsg.text}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveAds}
                      disabled={adsBusy}
                      className="h-9 px-3.5 bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white rounded-full text-[13px] font-medium cursor-pointer"
                    >
                      {adsBusy ? "Đang xử lý..." : "Lưu & kiểm tra quảng cáo"}
                    </button>
                    <button
                      type="button"
                      onClick={handleCheckAds}
                      disabled={adsBusy}
                      className="h-9 px-3.5 bg-white border border-[#D2D2D7] text-[#424245] rounded-full text-[13px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      Kiểm tra kết nối
                    </button>
                    <button
                      type="button"
                      onClick={handleSubscribeFeed}
                      disabled={adsBusy}
                      className="h-9 px-3.5 bg-white border border-[#D2D2D7] text-[#424245] rounded-full text-[13px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      Đăng ký nhận bình luận (feed)
                    </button>
                  </div>
                </div>

                {/* 4. CẤU HÌNH COOKIE FACEBOOK - MỞ TRANG CÁ NHÂN NHƯ PANCAKE V2 */}
                <div className="p-4 border border-[#D2D2D7]/80 rounded-[18px] bg-white space-y-3.5 shadow-none">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="text-[13px] font-medium text-[#1D1D1F]">
                          Cookie Facebook Quản Trị (Mở Trang cá nhân như Pancake v2)
                        </h3>
                        {fbCookieStatus.hasCookie ? (
                          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            Đang kết nối
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
                            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                            Chưa cấu hình
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6E6E73] mt-0.5">
                        Dùng để tự động giải mã Global UID và mở trực tiếp tường cá nhân Facebook của khách (không cần cài Extension).
                      </p>
                    </div>

                    {fbCookieStatus.hasCookie && !isEditingCookie && (
                      <button
                        onClick={() => setIsEditingCookie(true)}
                        className="h-9 px-3.5 text-[13px] font-medium text-[#424245] hover:text-[#1D1D1F] bg-white border border-[#D2D2D7] hover:bg-white rounded-full active:scale-[0.98] transition-all cursor-pointer shrink-0"
                      >
                        Cập nhật Cookie mới
                      </button>
                    )}
                  </div>

                  {fbCookieStatus.hasCookie && !isEditingCookie ? null : (
                    <div className="space-y-3 pt-1">
                      <div className="relative">
                        <textarea
                          rows={3}
                          value={fbCookie}
                          onChange={(e) => setFbCookie(e.target.value)}
                          placeholder="Dán chuỗi Cookie từ trình duyệt vào đây (chứa c_user=...; xs=...;)..."
                          className={`w-full p-2.5 pr-8 border border-[#D2D2D7] rounded-lg text-xs font-mono bg-[#F5F5F7] focus:bg-white outline-hidden focus:border-zinc-400 ${
                            !showFbCookie && fbCookie ? "blur-[3px] select-none hover:blur-none transition-all" : ""
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowFbCookie(!showFbCookie)}
                          className="absolute right-2.5 top-2.5 text-[#86868B] hover:text-[#424245]"
                          title={showFbCookie ? "Ẩn Cookie" : "Hiện rõ Cookie"}
                        >
                          {showFbCookie ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      <div className="p-3 bg-[#F5F5F7]/70 border border-[#D2D2D7]/80 rounded-[18px] text-xs text-blue-900 space-y-2">
                        <p className="font-medium text-blue-900 flex items-center space-x-1.5">
                          <span>💡 Hướng dẫn lấy Cookie chuẩn 100% (Tab Network):</span>
                        </p>
                        <p className="text-[#515154] leading-relaxed text-xs">
                          <em>Lưu ý: Do Facebook đặt c_user và xs ở chế độ bảo mật cao (HttpOnly), lệnh Console sẽ bị Facebook ẩn đi. Anh lấy qua tab Network cực kỳ nhanh theo 4 bước sau:</em>
                        </p>
                        <ol className="list-decimal list-inside text-blue-800 space-y-1 pl-1 leading-relaxed">
                          <li>Mở tab Facebook (<code className="bg-white/80 px-1 py-0.5 rounded font-mono text-xs">facebook.com</code>) trên trình duyệt.</li>
                          <li>Bấm phím <strong>F12</strong> (hoặc chuột phải chọn <em>Kiểm tra / Inspect</em>) → bấm vào tab <strong>Network</strong> (Mạng).</li>
                          <li>Bấm <strong>F5</strong> để tải lại trang Facebook một lần.</li>
                          <li>Bấm vào dòng đầu tiên (tên là <code className="bg-white/80 px-1 py-0.5 rounded font-mono text-xs">www.facebook.com</code>) → ở khung bên phải chọn tab <strong>Headers</strong> → cuộn xuống mục <strong>Request Headers</strong> → tìm dòng <strong>Cookie:</strong> → chuột phải chọn <strong>Copy value</strong> (hoặc bôi đen toàn bộ).</li>
                        </ol>
                        <p className="text-[#6E6E73] text-xs pt-1 border-t border-[#D2D2D7]/60">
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
                            className="px-3 py-2 text-xs text-[#515154] hover:bg-[#F5F5F7] rounded-lg font-medium cursor-pointer"
                          >
                            Hủy bỏ
                          </button>
                        )}

                        <button
                          onClick={handleSaveFbCookie}
                          disabled={isTestingFbCookie || !fbCookie.trim()}
                          className={`h-9 px-4 font-medium text-[13px] rounded-lg shadow-none flex items-center space-x-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                            fbCookie.trim() && !isTestingFbCookie
                              ? "bg-[#0071E3] hover:bg-[#0077ED] text-white"
                              : "bg-[#F5F5F7] text-[#86868B] cursor-not-allowed"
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
                <div className="p-4 border border-[#D2D2D7]/80 rounded-[18px] bg-white space-y-3.5 shadow-none">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="text-[13px] font-medium text-[#1D1D1F]">
                          Tiện Ích Trình Duyệt: FB CRM Profile Helper (Phương án 1)
                        </h3>
                        {isExtensionDetected ? (
                          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            <span>Đang hoạt động trên trình duyệt</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
                            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            <span>Chưa nạp vào trình duyệt</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6E6E73] mt-0.5">
                        Tiện ích mở rộng chạy trên Microsoft Edge / Google Chrome, cho phép click avatar mở thẳng Facebook cá nhân trong 0.5s y hệt Pancake v2.
                      </p>
                    </div>

                    <button
                      onClick={checkExtension}
                      className="h-9 px-3.5 text-[13px] font-medium text-[#424245] hover:text-[#1D1D1F] bg-white border border-[#D2D2D7] hover:bg-white rounded-full active:scale-[0.98] transition-all cursor-pointer shrink-0 flex items-center space-x-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Kiểm tra lại</span>
                    </button>
                  </div>

                </div>
              </div>
            )}

            {/* TAB: HỖ TRỢ TRẢ LỜI (QUICK REPLIES - PANCAKE) */}
            {activeTab === "QUICK_REPLIES" && (
              <div className="space-y-5">
                {/* Header & Sub-nav */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3 border-b border-[#D2D2D7]/80 gap-3">
                  <div>
                    <h2 className="text-[13px] font-medium text-[#1D1D1F] flex items-center space-x-2">
                      <MessageSquareText className="w-4 h-4 text-[#424245]" />
                      <span>Hỗ Trợ Trả Lời (Mẫu tin nhắn nhanh)</span>
                    </h2>
                    <p className="text-xs text-[#6E6E73] mt-0.5">
                      Cấu hình phím tắt nhanh (gõ <code className="bg-[#F5F5F7] text-[#1D1D1F] px-1 py-0.5 rounded font-mono font-medium">/</code> ở khung chat) chuẩn như giao diện Pancake
                    </p>
                  </div>

                  <div className="flex items-center space-x-2.5">
                    {/* Search box */}
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={quickReplySearch}
                        onChange={(e) => setQuickReplySearch(e.target.value)}
                        placeholder="Tìm phím tắt, nội dung..."
                        className="pl-8 pr-3 py-1.5 bg-white border border-[#D2D2D7] rounded-lg text-xs text-[#1D1D1F] focus:outline-hidden focus:border-zinc-400 w-48 sm:w-56"
                      />
                      {quickReplySearch && (
                        <button
                          onClick={() => setQuickReplySearch("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#515154] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Button thêm mẫu */}
                    <button
                      onClick={openAddReplyModal}
                      className="h-9 px-3.5 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium flex items-center space-x-1.5 transition-all shadow-none cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm mẫu</span>
                    </button>
                  </div>
                </div>

                {/* Sub-tabs: Trả lời nhanh */}
                <div className="flex items-center space-x-4 border-b border-[#D2D2D7] text-xs">
                  <button className="pb-2 font-medium text-[#424245] border-b-2 border-blue-600 flex items-center space-x-1.5">
                    <span>Trả lời nhanh</span>
                    <span className="bg-[#F5F5F7] text-blue-800 px-1.5 py-0.2 rounded-full text-xs font-medium">
                      {quickReplies.length}
                    </span>
                  </button>
                </div>

                {/* Grid 2 cột: Bảng tin nhắn + Bảng cấu hình & Chủ đề */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Cột trái (8/12): Danh sách mẫu trả lời */}
                  <div className="lg:col-span-8 space-y-3">
                    <div className="border border-[#D2D2D7] rounded-[18px] overflow-hidden bg-white shadow-none">
                      <table className="w-full text-left text-[13px]">
                        <thead className="bg-[#F5F5F7] border-b border-[#D2D2D7] text-xs font-medium uppercase tracking-wide text-[#6E6E73]">
                          <tr>
                            <th className="py-2.5 px-3 text-center w-12">STT</th>
                            <th className="py-2.5 px-3 w-28">Ký tự tắt</th>
                            <th className="py-2.5 px-3">Tin nhắn</th>
                            <th className="py-2.5 px-3 w-28">Chủ đề</th>
                            <th className="py-2.5 px-3 text-right w-20">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8E8ED]">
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
                                  <td colSpan={5} className="py-8 text-center text-[#86868B] text-xs">
                                    Không tìm thấy mẫu trả lời nhanh nào.
                                  </td>
                                </tr>
                              );
                            }

                            return filtered.map((item, idx) => (
                              <tr key={item.id} className="hover:bg-[#F5F5F7]/70 transition-colors group">
                                <td className="py-2.5 px-3 text-center font-mono text-[#86868B] text-xs">
                                  {idx + 1}
                                </td>
                                <td className="py-2.5 px-3">
                                  <span className="font-mono font-medium text-xs px-2 py-0.5 rounded-md bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7]/80 group-hover:border-blue-300 group-hover:bg-[#F5F5F7] group-hover:text-[#1D1D1F] transition-colors inline-block">
                                    /{item.shortcut}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="text-[#1D1D1F] leading-relaxed text-xs break-words max-h-24 overflow-y-auto">
                                    {item.content}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3">
                                  {item.topic ? (
                                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7]/60 inline-block">
                                      {item.topic}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-[#86868B] italic">Chung</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <div className="flex items-center justify-end space-x-1.5 opacity-80 group-hover:opacity-100">
                                    <button
                                      onClick={() => openEditReplyModal(item)}
                                      className="p-1 text-[#6E6E73] hover:text-[#424245] hover:bg-[#F5F5F7] rounded-md transition-colors cursor-pointer"
                                      title="Sửa mẫu"
                                    >
                                      <Edit className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteQuickReply(item.id, item.shortcut)}
                                      className="p-1 text-[#86868B] hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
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
                    <div className="p-4 border border-[#D2D2D7]/80 rounded-[18px] bg-[#F5F5F7]/60 space-y-3.5">
                      <div className="flex items-center space-x-2 border-b border-[#D2D2D7] pb-2">
                        <Zap className="w-4 h-4 text-amber-500" />
                        <h4 className="text-xs font-medium text-[#1D1D1F] uppercase tracking-wider">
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
                            className="mt-0.5 rounded text-[#424245] focus:ring-blue-500"
                          />
                          <div>
                            <span className="font-medium text-[#1D1D1F] block">
                              Gợi ý mẫu trả lời nhanh khi nhập /
                            </span>
                            <span className="text-xs text-[#6E6E73] leading-tight block mt-0.5">
                              Tự động hiện danh sách gợi ý khi gõ ký tự / ở khung chat
                            </span>
                          </div>
                        </label>

                        {/* Toggle Gửi ngay */}
                        <label className="flex items-start space-x-2.5 cursor-pointer pt-2 border-t border-[#D2D2D7]/60">
                          <input
                            type="checkbox"
                            checked={isQuickReplyAutoSend}
                            onChange={(e) => setIsQuickReplyAutoSend(e.target.checked)}
                            className="mt-0.5 rounded text-[#424245] focus:ring-blue-500"
                          />
                          <div>
                            <span className="font-medium text-[#1D1D1F] block">
                              Gửi ngay mẫu trả lời nhanh khi chọn
                            </span>
                            <span className="text-xs text-[#6E6E73] leading-tight block mt-0.5">
                              Khi click hoặc nhấn Enter chọn mẫu, tin nhắn sẽ gửi đi ngay lập tức
                            </span>
                          </div>
                        </label>
                      </div>
                    </div>

                    {/* Hộp 2: Chủ đề câu trả lời nhanh */}
                    <div className="p-4 border border-[#D2D2D7]/80 rounded-[18px] bg-white space-y-3">
                      <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                        <h4 className="text-xs font-medium text-[#1D1D1F] uppercase tracking-wider">
                          Chủ đề câu trả lời nhanh
                        </h4>
                        <span className="text-xs text-[#86868B] font-medium">Lọc theo thẻ</span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => setSelectedTopicFilter("ALL")}
                          className={`text-xs px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                            selectedTopicFilter === "ALL"
                              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium shadow-none"
                              : "bg-[#F5F5F7] text-[#424245] hover:bg-zinc-200"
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
                                  ? "bg-[#0071E3] text-white font-medium shadow-none"
                                  : "bg-[#F5F5F7] text-[#424245] hover:bg-zinc-200"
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

            {/* TAB 2: CHIA HỘI THOẠI & SALE */}
            {activeTab === "ROUTING" && (
              <div className="space-y-4">
                <div className="border-b border-gray-100 pb-3">
                  <h2 className="text-[13px] font-medium text-gray-900">
                    Cài Đặt Chia Hội Thoại Tự Động Cho Sale
                  </h2>
                </div>

                <div className="space-y-3">
                  <label className="p-3.5 border border-blue-600 bg-[#F5F5F7]/50 rounded-[18px] flex items-start space-x-3 cursor-pointer">
                    <input
                      type="radio"
                      name="routing"
                      defaultChecked
                      className="mt-0.5 text-[#424245]"
                    />
                    <div>
                      <strong className="text-xs text-gray-900 block">
                        Xoay vòng Round-robin (Được đề xuất)
                      </strong>
                      <span className="text-xs text-gray-600">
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
                  <h2 className="text-[13px] font-medium text-gray-900">Danh Sách Thẻ Hội Thoại</h2>
                  <button
                    onClick={openAddTagModal}
                    className="h-9 px-3.5 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium flex items-center space-x-1.5 transition-all shadow-none cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm thẻ</span>
                  </button>
                </div>

                <p className="text-xs text-[#6E6E73]">
                  Thẻ dùng để gắn cho hội thoại trong Hộp thư (vd Khách Mới, Có SĐT). Hội thoại mới tự gắn
                  thẻ &ldquo;Khách Mới&rdquo; (và &ldquo;Có SĐT&rdquo; nếu phát hiện số điện thoại).
                </p>

                {tags.length === 0 ? (
                  <div className="py-8 text-center text-[#86868B] text-xs border border-dashed border-[#D2D2D7] rounded-[18px]">
                    Chưa có thẻ nào. Bấm &ldquo;Thêm thẻ&rdquo; để tạo thẻ đầu tiên.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {tags.map((tag) => (
                      <div
                        key={tag.id}
                        className="p-3.5 border border-gray-200 rounded-[18px] flex items-center justify-between bg-white shadow-none group"
                      >
                        <div className="flex flex-col items-start gap-1 min-w-0">
                          <span
                            className={`text-xs font-medium px-2.5 py-1 rounded-lg ${tag.bgColor} ${tag.textColor}`}
                          >
                            {tag.name}
                          </span>
                          <span className="text-xs text-[#86868B] pl-1">
                            {tag.conversationCount ?? 0} hội thoại
                          </span>
                        </div>
                        <div className="flex items-center space-x-1 shrink-0">
                          <button
                            onClick={() => openEditTagModal(tag)}
                            className="p-1 text-[#6E6E73] hover:text-[#424245] hover:bg-[#F5F5F7] rounded-md transition-colors cursor-pointer"
                            title="Sửa thẻ"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeletingTag(tag)}
                            className="p-1 text-[#86868B] hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                            title="Xóa thẻ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: MA TRẬN PHÂN QUYỀN RBAC */}
            {activeTab === "RBAC" && (
              <div className="space-y-4">
                <div className="border-b border-gray-100 pb-3">
                  <h2 className="text-[13px] font-medium text-gray-900">
                    Ma Trận Phân Quyền Chi Tiết (RBAC Matrix)
                  </h2>
                </div>

                <div className="overflow-x-auto border border-gray-200 rounded-[18px]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F5F5F7] border-b border-[#D2D2D7] text-xs font-medium uppercase tracking-wide text-[#6E6E73]">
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
                          <td className="py-2.5 px-3 font-medium text-gray-800">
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
                                  className="w-4 h-4 text-[#424245] rounded cursor-pointer"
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
                  <h2 className="text-[13px] font-medium text-gray-900">
                    Cấu Hình API Token & Đơn Vị Vận Chuyển
                  </h2>
                </div>

                <div className="space-y-3">
                  {[
                    { name: "Giao Hàng Nhanh (GHN)", code: "GHN" as CarrierProvider, token: "ghn_prod_token_99182371" },
                    { name: "Giao Hàng Tiết Kiệm (GHTK)", code: "GHTK" as CarrierProvider, token: "ghtk_token_a8849201" },
                    { name: "Shopee Xpress (SPX)", code: "SPX" as CarrierProvider },
                    { name: "Viettel Post", code: "VIETTEL_POST" as CarrierProvider, token: "vtpost_token_77192" },
                    { name: "J&T Express", code: "JT_EXPRESS" as CarrierProvider, token: "jt_api_key_88410" },
                  ].map((carrier) => (
                    <div
                      key={carrier.code}
                      className="p-4 border border-gray-200 rounded-[18px] bg-white space-y-2.5 shadow-none"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-medium text-gray-900">{carrier.name}</h4>
                        <div className="flex items-center space-x-2">
                          {carrier.code === "SPX" ? (
                            spxStatus?.configured ? (
                              <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                🟢 Đã kết nối
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-gray-500 bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                                ⚪ Chưa cấu hình
                              </span>
                            )
                          ) : (
                            <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              🟢 Đã kích hoạt
                            </span>
                          )}
                          <button
                            onClick={() => openCarrierConfig(carrier.code)}
                            className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg flex items-center space-x-1"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Cấu hình chi tiết</span>
                          </button>
                        </div>
                      </div>
                      {carrier.code === "SPX" && spxStatus?.configured && (
                        <p className="text-xs text-[#6E6E73]">
                          Mã User: <span className="font-mono text-[#1D1D1F]">{spxStatus.maskedUserCode}</span> ·
                          Secret Key đã lưu trên máy chủ, không hiển thị lại.
                        </p>
                      )}
                      {carrier.code === "SPX" && spxStatus && !spxStatus.configured && (
                        <p className="text-xs text-[#6E6E73]">
                          Chưa nhập Mã User / Secret Key. Bấm “Cấu hình chi tiết” để kết nối.
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {/* Mau in van don SPX (nhan giao hang) */}
                <div className="p-4 border border-gray-200 rounded-[18px] bg-white space-y-2.5 shadow-none">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-medium text-gray-900">
                      Mẫu in vận đơn SPX
                    </h4>
                    <span className="text-xs font-medium text-gray-500 bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                      {labelTemplateIsDefault ? "Mẫu mặc định (Pancake)" : "Đã chỉnh sửa"}
                    </span>
                  </div>
                  <p className="text-xs text-[#6E6E73] leading-relaxed">
                    Mẫu nhãn giao hàng SPX dùng để in vận đơn: có mã vạch, mã QR, mã phân
                    loại, địa chỉ in trên nhãn, địa chỉ người nhận và bảng nội dung hàng.
                    Địa chỉ in trên nhãn là cấu hình riêng, tách khỏi địa chỉ kho/lấy hàng SPX.
                  </p>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#1D1D1F] block">
                      Địa chỉ in trên nhãn
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={labelAddress}
                        onChange={(e) => setLabelAddress(e.target.value)}
                        className="flex-1 h-9 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px]"
                      />
                      <button
                        onClick={saveLabelAddress}
                        disabled={labelAddressSaving || !labelAddress.trim()}
                        className="px-3 h-9 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg disabled:opacity-50"
                      >
                        Lưu địa chỉ nhãn
                      </button>
                    </div>
                    <p className="text-[11px] text-[#6E6E73]">
                      Chỉ dùng để in trên nhãn. Địa chỉ kho/lấy hàng SPX vẫn sửa trong cấu hình SPX.
                    </p>
                  </div>
                  <p className="text-xs text-[#6E6E73] leading-relaxed">
                    Dữ liệu tự điền: {"{PRINTING_COUNT}"} {"{PRINTING_TIME}"}{" "}
                    {"{TRACKING_BARCODE}"} {"{TRACKING_QR}"} {"{SORT_CODE}"}{" "}
                    {"{LABEL_SENDER_ADDRESS}"} {"{WAREHOUSE_PHONE_NUMBER_HIDE}"}{" "}
                    {"{SHIPPING_ADDRESS_HIDE}"} {"{BUYER_PHONE_NUMBER_HIDDEN}"}{" "}
                    {"{TOTAL_PRODUCT_QUANTITY}"} {"{PRODUCT_CUSTOM}"}.
                  </p>
                  {labelMsg && (
                    <p className="text-xs text-emerald-700">{labelMsg}</p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={openLabelPreview}
                      className="px-2.5 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg flex items-center space-x-1 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Xem trước mẫu</span>
                    </button>
                    <button
                      onClick={openLabelEditor}
                      className="px-2.5 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg flex items-center space-x-1 cursor-pointer"
                    >
                      <Edit className="w-3 h-3" />
                      <span>Chỉnh sửa mẫu</span>
                    </button>
                    <button
                      onClick={restoreDefaultLabelTemplate}
                      disabled={labelSaving || labelTemplateIsDefault}
                      title={labelTemplateIsDefault ? "Đang dùng mẫu mặc định (Pancake)" : "Khôi phục mẫu in vận đơn SPX về bản mặc định (lấy từ Pancake)"}
                      className="px-2.5 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg flex items-center space-x-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Khôi phục mẫu mặc định</span>
                    </button>
                  </div>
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
          <div className="bg-white rounded-[20px] shadow-lg border border-[#D2D2D7] w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-[#F5F5F7]/50">
              <div className="flex items-center space-x-2">
                <MessageSquareText className="w-4 h-4 text-[#424245]" />
                <h3 className="font-medium text-[13px] text-[#1D1D1F]">
                  {editingReply ? "Chỉnh sửa mẫu trả lời nhanh" : "Thêm mẫu trả lời nhanh mới"}
                </h3>
              </div>
              <button
                onClick={() => setIsQuickReplyModalOpen(false)}
                className="text-[#86868B] hover:text-[#515154] p-1 rounded-lg hover:bg-[#F5F5F7] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveQuickReply} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1">
                    Ký tự tắt <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono font-medium text-[#86868B] text-xs">
                      /
                    </span>
                    <input
                      type="text"
                      required
                      value={formShortcut}
                      onChange={(e) => setFormShortcut(e.target.value.replace(/^\//, ""))}
                      placeholder="Ví dụ: km, g, dc..."
                      className="w-full pl-6 pr-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs font-mono font-medium text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1">
                    Chủ đề phân loại
                  </label>
                  <input
                    type="text"
                    list="reply-topics"
                    value={formTopic}
                    onChange={(e) => setFormTopic(e.target.value)}
                    placeholder="Báo giá, Khuyến mãi..."
                    className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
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
                <label className="block text-xs font-medium text-[#424245] mb-1">
                  Nội dung tin nhắn <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={5}
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  placeholder="Nhập nội dung mẫu trả lời gửi cho khách..."
                  className="w-full p-3 bg-white border border-zinc-300 rounded-lg text-xs text-[#1D1D1F] leading-relaxed focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none"
                />
                <p className="text-xs text-[#6E6E73] mt-1">
                  Mẹo: Kẹp giữa dấu <code className="bg-[#F5F5F7] px-1 py-0.5 rounded font-mono">*in đậm*</code>, hoặc dấu <code className="bg-[#F5F5F7] px-1 py-0.5 rounded font-mono">^in nghiêng^</code> để định dạng như Pancake.
                </p>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setIsQuickReplyModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-lg cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white text-[13px] font-medium rounded-full shadow-none cursor-pointer transition-all"
                >
                  {editingReply ? "Cập nhật mẫu" : "Lưu mẫu tin"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Them/Sua the Tag */}
      {isTagModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-[20px] shadow-lg border border-[#D2D2D7] w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-[#F5F5F7]/50">
              <div className="flex items-center space-x-2">
                <TagIcon className="w-4 h-4 text-[#424245]" />
                <h3 className="font-medium text-[13px] text-[#1D1D1F]">
                  {editingTag ? "Chỉnh sửa thẻ" : "Thêm thẻ mới"}
                </h3>
              </div>
              <button
                onClick={() => setIsTagModalOpen(false)}
                className="text-[#86868B] hover:text-[#515154] p-1 rounded-lg hover:bg-[#F5F5F7] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTag} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1">
                  Tên thẻ <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formTagName}
                  onChange={(e) => setFormTagName(e.target.value)}
                  placeholder="Ví dụ: Khách VIP, Cần gọi lại..."
                  className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1">Màu sắc</label>
                <div className="flex items-center gap-2 flex-wrap">
                  {TAG_COLOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.color}
                      type="button"
                      onClick={() => setFormTagColor(opt.color)}
                      title={opt.label}
                      className={`w-7 h-7 rounded-full cursor-pointer transition-all ${
                        formTagColor === opt.color
                          ? "ring-2 ring-offset-2 ring-[#0071E3] scale-110"
                          : "hover:scale-110"
                      }`}
                      style={{ backgroundColor: opt.color }}
                    />
                  ))}
                </div>
                <div className="mt-3">
                  <span className="text-xs text-[#6E6E73] mr-2">Xem trước:</span>
                  <span
                    className={`text-xs font-medium px-2.5 py-1 rounded-lg ${
                      tagColorClasses(formTagColor).bgColor
                    } ${tagColorClasses(formTagColor).textColor}`}
                  >
                    {formTagName.trim() || "Tên thẻ"}
                  </span>
                </div>
              </div>

              {formTagError && (
                <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {formTagError}
                </p>
              )}

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setIsTagModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-lg cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white text-[13px] font-medium rounded-full shadow-none cursor-pointer transition-all"
                >
                  {editingTag ? "Cập nhật thẻ" : "Lưu thẻ"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Xac nhan xoa the Tag */}
      {deletingTag && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-[20px] shadow-lg border border-[#D2D2D7] w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-[#F5F5F7]/50">
              <div className="flex items-center space-x-2">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <h3 className="font-medium text-[13px] text-[#1D1D1F]">Xóa thẻ tag</h3>
              </div>
              <button
                onClick={() => setDeletingTag(null)}
                className="text-[#86868B] hover:text-[#515154] p-1 rounded-lg hover:bg-[#F5F5F7] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-[#1D1D1F] leading-relaxed">
                Bạn có chắc chắn muốn xóa thẻ{" "}
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded-lg ${deletingTag.bgColor} ${deletingTag.textColor}`}
                >
                  {deletingTag.name}
                </span>{" "}
                ?
              </p>
              {(deletingTag.conversationCount ?? 0) > 0 ? (
                <p className="text-xs text-[#6E6E73] leading-relaxed">
                  Thẻ này đang gắn với {deletingTag.conversationCount} hội thoại. Xóa thẻ sẽ gỡ thẻ khỏi
                  các hội thoại đó (tin nhắn và đơn hàng không bị ảnh hưởng).
                </p>
              ) : (
                <p className="text-xs text-[#6E6E73] leading-relaxed">
                  Thẻ này chưa gắn với hội thoại nào.
                </p>
              )}
              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setDeletingTag(null)}
                  className="px-3.5 py-2 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-lg cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteTag}
                  className="h-9 px-4 bg-rose-600 hover:bg-rose-700 active:scale-[0.98] text-white text-[13px] font-medium rounded-full shadow-none cursor-pointer transition-all"
                >
                  Xóa thẻ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Sua mau in van don SPX */}
      {isLabelEditorOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-[20px] shadow-lg border border-[#D2D2D7] w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-[#F5F5F7]/50">
              <div className="flex items-center space-x-2">
                <Printer className="w-4 h-4 text-[#424245]" />
                <h3 className="font-medium text-[13px] text-[#1D1D1F]">
                  Chỉnh sửa mẫu in vận đơn SPX
                </h3>
              </div>
              <button
                onClick={() => setIsLabelEditorOpen(false)}
                className="text-[#86868B] hover:text-[#515154] p-1 rounded-lg hover:bg-[#F5F5F7] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Mẫu HTML nhãn giao hàng SPX. Giữ nguyên các placeholder trong ngoặc{" "}
                {"{ }"} để app tự điền dữ liệu thật khi in (mã vạch, mã QR, mã phân
                loại, địa chỉ, nội dung hàng...). Mẫu phải còn {"{TRACKING_BARCODE}"}{" "}
                và {"{TRACKING_QR}"} thì nhãn in ra mới quét được.
              </p>
              <textarea
                value={labelEditorText}
                onChange={(e) => setLabelEditorText(e.target.value)}
                rows={18}
                spellCheck={false}
                className="w-full p-3 bg-white border border-zinc-300 rounded-lg text-xs font-mono text-[#1D1D1F] leading-relaxed focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-y"
              />
              {labelMsg && <p className="text-xs text-rose-600">{labelMsg}</p>}
              <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={restoreDefaultLabelTemplate}
                  disabled={labelSaving}
                  className="px-3.5 py-2 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  Khôi phục mẫu mặc định
                </button>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setIsLabelEditorOpen(false)}
                    className="px-3.5 py-2 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-lg cursor-pointer"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="button"
                    onClick={saveLabelTemplate}
                    disabled={labelSaving}
                    className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white text-[13px] font-medium rounded-full shadow-none cursor-pointer transition-all disabled:opacity-50"
                  >
                    {labelSaving ? "Đang lưu..." : "Lưu mẫu"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xem truoc mau in van don SPX */}
      {isLabelPreviewOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-[20px] shadow-lg border border-[#D2D2D7] w-full max-w-xl overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-[#F5F5F7]/50">
              <div className="flex items-center space-x-2">
                <Eye className="w-4 h-4 text-[#424245]" />
                <h3 className="font-medium text-[13px] text-[#1D1D1F]">
                  Xem trước mẫu in vận đơn SPX
                </h3>
              </div>
              <button
                onClick={() => setIsLabelPreviewOpen(false)}
                className="text-[#86868B] hover:text-[#515154] p-1 rounded-lg hover:bg-[#F5F5F7] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-[#6E6E73]">
                Bản xem trước dùng dữ liệu mẫu (mã vận đơn SPXVN06394765410C). Khi in
                đơn thật, app điền đúng dữ liệu của đơn đó.
              </p>
              {labelPreviewLoading && (
                <p className="text-sm text-muted-foreground py-8 text-center">
                  Đang tạo bản xem trước...
                </p>
              )}
              {!labelPreviewLoading && labelPreviewHtml && (
                <iframe
                  sandbox=""
                  title="Xem trước mẫu in vận đơn SPX"
                  srcDoc={labelPreviewHtml}
                  className="border border-border rounded-lg bg-white block mx-auto"
                  style={{ height: 460, width: 380 }}
                />
              )}
              {!labelPreviewLoading && !labelPreviewHtml && labelMsg && (
                <p className="text-sm text-rose-600 py-4">{labelMsg}</p>
              )}
              <div className="flex items-center justify-end pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setIsLabelPreviewOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-lg cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <CarrierConfigModal
        isOpen={isCarrierModalOpen}
        onClose={() => setIsCarrierModalOpen(false)}
        carrierCode={selectedCarrierToConfig}
      />

    </>
  );
}
