"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Send,
  Phone,
  ExternalLink,
  Mail,
  CheckCheck,
  Smile,
  Paperclip,
  Image as ImageIcon,
  X,
  FileText,
  Loader2,
  Zap,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  MessageSquare,
  Truck,
  Search,
  Tag,
  Menu,
  Plus,
  Reply,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { VIETNAMESE_PHONE_REGEX } from "@/lib/phoneHelpers";
import { CustomerAvatar } from "./CustomerAvatar";
import dynamic from "next/dynamic";
// Modal nang (keo AddressPicker + JSON dia gioi): chi tai khi mo.
const CreateOrderDedicatedModal = dynamic(
  () => import("@/components/modals/CreateOrderDedicatedModal").then((m) => m.CreateOrderDedicatedModal),
  { ssr: false }
);
const OrderPancakeDetailModal = dynamic(
  () => import("@/components/modals/OrderPancakeDetailModal").then((m) => m.OrderPancakeDetailModal),
  { ssr: false }
);
import { ChatActionDrawer } from "./ChatActionDrawer";
import { getFacebookProfileOrSearchUrl, safeFacebookUrl } from "@/lib/facebookUrlHelper";
import { formatMessageTooltip, resolveMessageDate } from "@/lib/messageTime";
import { MessageAttachment, QuickReply, Order } from "@/types";
import { EmojiPickerPopover } from "./EmojiPickerPopover";
import { QuickReplySlashMenu } from "./QuickReplySlashMenu";
import { isAllowedFacebookCdnUrl, isAudioAttachment } from "@/lib/messageAttachments";
import { getMessengerReplyWindow } from "@/lib/humanAgentLogic";

function getSafeAttachmentUrl(url?: string): string {
  if (!url) return "#";
  const trimmed = url.trim();
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/uploads/") ||
    trimmed.startsWith("/api/upload/")
  ) {
    return trimmed;
  }
  return "#";
}

function formatAudioDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function AudioAttachmentPlayer({
  messageId,
  attachment,
  attachmentIndex,
  isAgent,
}: {
  messageId: string;
  attachment: MessageAttachment;
  attachmentIndex: number;
  isAgent: boolean;
}) {
  const [duration, setDuration] = useState("");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const directUrl = getSafeAttachmentUrl(attachment.url);
  const useProxy = isAllowedFacebookCdnUrl(attachment.url);
  const baseSrc = useProxy
    ? `/api/facebook/messages/${encodeURIComponent(messageId)}/attachments/${attachmentIndex}`
    : directUrl;
  const src = baseSrc !== "#" && retry > 0 ? `${baseSrc}${baseSrc.includes("?") ? "&" : "?"}retry=${retry}` : baseSrc;

  return (
    <div
      className={`w-[280px] max-w-[calc(100vw-96px)] rounded-[18px] border p-2.5 shadow-none ${
        isAgent
          ? "bg-[#0071E3]/80 border-[#0071E3]/40 text-white"
          : "bg-white border-[#D2D2D7] text-[#1D1D1F]"
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <span className="font-medium">Tin nhắn thoại</span>
        <span className="tabular-nums opacity-75">{duration || "Đang tải…"}</span>
      </div>
      {src !== "#" && !failed ? (
        <audio
          key={retry}
          src={src}
          controls
          preload="metadata"
          className="h-9 w-full"
          onLoadedMetadata={(event) => {
            setDuration(formatAudioDuration(event.currentTarget.duration));
            setFailed(false);
          }}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="flex items-center justify-between gap-2 text-xs" role="alert">
          <span>Không tải được tin thoại.</span>
          <button
            type="button"
            className="shrink-0 rounded-full border border-current px-2.5 py-1 font-medium cursor-pointer"
            onClick={() => {
              setFailed(false);
              setDuration("");
              setRetry((value) => value + 1);
            }}
          >
            Thử lại
          </button>
        </div>
      )}
      {src !== "#" && (
        <a
          href={src}
          download={attachment.name || "tin-nhan-thoai.ogg"}
          className="mt-1.5 inline-block text-[11px] underline underline-offset-2 opacity-80 hover:opacity-100"
        >
          Tải file thoại
        </a>
      )}
    </div>
  );
}

// Tin he thong Meta gui khi Trang tra loi binh luan tren bai viet:
// "Bạn đang phản hồi bình luận của người dùng về bài viết trên Trang
// của mình. Xem bình luận.(https://facebook.com/...)".
// Tra ve URL binh luan goc neu dung mau nay, khong thi tra null.
// Hien thi dang the he thong (khong phai bong bong chat) + link "Xem
// bình luận" bam duoc.
const COMMENT_REPLY_NOTICE_PREFIX =
  "Bạn đang phản hồi bình luận của người dùng về bài viết trên Trang của mình.";
function parseCommentReplyNotice(content: string): string | null {
  if (!content.startsWith(COMMENT_REPLY_NOTICE_PREFIX)) return null;
  const m = content.match(/https?:\/\/[^\s)]+/);
  return m ? m[0] : null;
}

export function ChatMiddleColumn({
  className,
  onBackToList,
}: {
  // className them tu trang cha (vd "hidden md:flex" khi mobile dang xem
  // danh sach). onBackToList: nut quay lai danh sach (chi hien tren mobile).
  className?: string;
  onBackToList?: () => void;
}) {
  // Selector hep: chi hoi thoai dang mo + tin cua no + khach cua no, de
  // poll hoi thoai khac / go phim khong render lai ca cot chat.
  const {
    activeConv,
    selectedConversationId,
    conversationMessages,
    activeCustomerRecord,
    tags,
    sendMessage,
    retrySendMessage,
    fetchConversationMessages,
    toggleTagOnConversation,
    toggleConversationReadStatus,
    toggleMessageReaction,
    quickReplies,
    isQuickReplyAutoSend,
    fetchQuickReplies,
    applyDetectedPhoneToCustomer,
    setActiveRightTab,
    ordersById,
    fetchOrdersPage,
    setSearchQuery,
    uiError,
    clearActionError,
    conversationDraft,
    setConversationDraft,
    clearConversationDraft,
    isQuickReplySlashEnabled,
  } = useCrmStore(
    useShallow((s) => {
      // Khong fallback hoi thoai dau tien: selected khong con trong
      // danh sach thi hien trang thai chua chon, tranh gui nham khach.
      const conv = s.conversations.find(
        (c) => c.id === s.selectedConversationId
      );
      return {
        activeConv: conv,
        selectedConversationId: s.selectedConversationId,
        conversationMessages: conv ? s.messages[conv.id] : undefined,
        activeCustomerRecord: conv ? s.customers[conv.customerId] : undefined,
        tags: s.tags,
        sendMessage: s.sendMessage,
        retrySendMessage: s.retrySendMessage,
        fetchConversationMessages: s.fetchConversationMessages,
        toggleTagOnConversation: s.toggleTagOnConversation,
        toggleConversationReadStatus: s.toggleConversationReadStatus,
        toggleMessageReaction: s.toggleMessageReaction,
        quickReplies: s.quickReplies,
        isQuickReplyAutoSend: s.isQuickReplyAutoSend,
        fetchQuickReplies: s.fetchQuickReplies,
        applyDetectedPhoneToCustomer: s.applyDetectedPhoneToCustomer,
        setActiveRightTab: s.setActiveRightTab,
        ordersById: s.ordersById,
        fetchOrdersPage: s.fetchOrdersPage,
        setSearchQuery: s.setSearchQuery,
        uiError: s.uiError,
        clearActionError: s.clearActionError,
        conversationDraft: conv ? s.conversationDrafts[conv.id] : undefined,
        setConversationDraft: s.setConversationDraft,
        clearConversationDraft: s.clearConversationDraft,
        isQuickReplySlashEnabled: s.isQuickReplySlashEnabled,
      };
    })
  );
  const orders = useMemo(() => Object.values(ordersById), [ordersById]);

  // Draft tin/file/checkbox khoa theo hoi thoai trong store: doi khach
  // khong mang theo draft cua khach truoc, quay lai van con draft cu.
  const draftConversationId = activeConv?.id || "";
  const inputContent = conversationDraft?.content || "";
  const pendingAttachments = conversationDraft?.attachments || [];
  // Human Agent: chi khi khach da nhan qua 24h va chua qua 7 ngay,
  // nhan vien phai tu xac nhan minh tu soan/gui tay. Mac dinh tat va
  // draft bi xoa sau moi lan gui nen khong dung nham cho tin sau.
  const humanAgentConfirmed = conversationDraft?.humanAgentConfirmed || false;
  const setInputContent = (
    value: string | ((prev: string) => string)
  ) => {
    if (!draftConversationId) return;
    const prev =
      useCrmStore.getState().conversationDrafts[draftConversationId]?.content || "";
    setConversationDraft(draftConversationId, {
      content: typeof value === "function" ? value(prev) : value,
    });
  };
  const setPendingAttachments = (
    value:
      | MessageAttachment[]
      | ((prev: MessageAttachment[]) => MessageAttachment[])
  ) => {
    if (!draftConversationId) return;
    const prev =
      useCrmStore.getState().conversationDrafts[draftConversationId]
        ?.attachments || [];
    setConversationDraft(draftConversationId, {
      attachments: typeof value === "function" ? value(prev) : value,
    });
  };
  const setHumanAgentConfirmed = (value: boolean) => {
    if (!draftConversationId) return;
    setConversationDraft(draftConversationId, { humanAgentConfirmed: value });
  };
  const replyToDraft = conversationDraft?.replyTo;
  const setReplyToDraft = (replyTo: typeof replyToDraft) => {
    if (!draftConversationId) return;
    setConversationDraft(draftConversationId, { replyTo });
  };
  const [isEmojiOpen, setIsEmojiOpen] = useState(false);
  const [uploadingByConversation, setUploadingByConversation] = useState<
    Record<string, number>
  >({});
  const isUploading = (uploadingByConversation[draftConversationId] || 0) > 0;

  // Trạng thái trả lời nhanh gõ / như Pancake
  const [slashQuery, setSlashQuery] = useState("");
  const [isSlashMenuOpen, setIsSlashMenuOpen] = useState(false);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);

  // Trạng thái giữ thanh thả cảm xúc khi click
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);

  // Tooltip ngay gio khi CHAM vao tin (mobile khong co hover).
  // Bam vao tin thi hien, bam lai / bam tin khac thi tat / doi.
  const [activeTooltipMsgId, setActiveTooltipMsgId] = useState<string | null>(null);

  // Modal Tao don tren dien thoai (desktop dung cot phai "Tao don POS").
  const [isCreateOrderOpen, setIsCreateOrderOpen] = useState(false);

  // Man 2 mobile kieu Pancake: menu hanh dong truot tu phai, hang the
  // (an tren mobile, bat bang icon the o header), chi tiet don mo tu
  // menu, toast nhe thay alert(), tim kiem trong hoi thoai.
  const [isActionDrawerOpen, setIsActionDrawerOpen] = useState(false);
  const [mobileTagsOpen, setMobileTagsOpen] = useState(false);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  };
  // Loi thao tac optimistic (tag/AI/emoji) tu store -> toast ro rang.
  useEffect(() => {
    if (!uiError) return;
    showToast(uiError);
    clearActionError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiError]);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [chatSearchIdx, setChatSearchIdx] = useState(0);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [commentReplyMode, setCommentReplyMode] = useState<"public" | "private">("public");
  const ordersFetchedRef = useRef(false);

  // Doi hoi thoai: dong menu/modal/tim kiem cua khach truoc (draft tin
  // da khoa rieng trong store nen khong bi xoa o day).
  const prevConversationIdRef = useRef<string>("");
  useEffect(() => {
    const id = activeConv?.id || "";
    if (prevConversationIdRef.current && prevConversationIdRef.current !== id) {
      setIsEmojiOpen(false);
      setIsSlashMenuOpen(false);
      setSlashQuery("");
      setActiveReactionMsgId(null);
      setActiveTooltipMsgId(null);
      setIsCreateOrderOpen(false);
      setIsActionDrawerOpen(false);
      setMobileTagsOpen(false);
      setViewingOrder(null);
      setChatSearchOpen(false);
      setChatSearchQuery("");
    }
    prevConversationIdRef.current = id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConv?.id]);


  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-reaction-container]")) {
        setActiveReactionMsgId(null);
      }
    };
    document.addEventListener("mousedown", handleDocumentClick);
    return () => document.removeEventListener("mousedown", handleDocumentClick);
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchQuickReplies();
  }, [fetchQuickReplies]);

  const cleanQuery = slashQuery.toLowerCase().replace(/^\//, "").trim();
  const filteredQuickReplies = useMemo(() => {
    return quickReplies.filter(
      (qr) =>
        !cleanQuery ||
        qr.shortcut.toLowerCase().includes(cleanQuery) ||
        qr.content.toLowerCase().includes(cleanQuery) ||
        qr.topic?.toLowerCase().includes(cleanQuery)
    );
  }, [quickReplies, cleanQuery]);

  // Hoi thoai binh luan: mot khach tren mot bai viet, tra loi cong khai
  // hoac nhan rieng ngay trong Hop thu.
  const isComment = activeConv?.kind === "comment";
  const isAdComment =
    activeConv?.sourceKind === "ad_comment" ||
    activeConv?.sourceKind === "dark_post_comment";
  const sourceTypeLabel = isAdComment
    ? "Quảng cáo"
    : activeConv?.adInfo?.type === "video"
      ? "Video"
      : "Bài viết";
  const activeCustomer = activeConv
    ? activeCustomerRecord || {
        id: activeConv.customerId,
        name: activeConv.customerName || "Khách Hàng Facebook",
        phone: activeConv.customerPhone || "",
        carrier: "Khác" as const,
        avatar: activeConv.customerAvatar || "",
        fbProfileUrl: activeConv.customerFbProfileUrl,
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: "",
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      }
    : null;
  const conversationMessagesList = conversationMessages || [];
  // Tin template SPX ma Meta khong tra noi dung chi con chu chung
  // "Tin nhắn Facebook". Khi da co su kien he thong SPX cung moc
  // (lech toi da 30 phut) thi an ban generic trong timeline de tranh
  // trung/lam roi; ban ghi goc van giu nguyen trong kho.
  const spxEventTimes = conversationMessagesList
    .filter(
      (m) => m.senderType === "SYSTEM" && String(m.id).startsWith("spx_event_")
    )
    .map((m) => new Date(m.createdAt || 0).getTime())
    .filter((t) => Number.isFinite(t) && t > 0);
  const sortedConversationMessages = [...conversationMessagesList].sort(
    (a, b) =>
      new Date(a.createdAt || 0).getTime() -
      new Date(b.createdAt || 0).getTime()
  );
  const visibleConversationMessages = sortedConversationMessages.filter((m) => {
    if (m.senderType !== "AGENT" || m.content !== "Tin nhắn Facebook") return true;
    const t = new Date(m.createdAt || 0).getTime();
    if (!Number.isFinite(t) || t <= 0) return true;
    return !spxEventTimes.some((eventTime) => Math.abs(eventTime - t) <= 30 * 60 * 1000);
  });

  const latestCustomerMessageAt = [...sortedConversationMessages]
    .reverse()
    .find((m) => m.senderType === "CUSTOMER")?.createdAt;
  const isFacebookMessageConversation =
    activeConv?.platform === "FACEBOOK" && !isComment;
  const replyWindow = getMessengerReplyWindow(latestCustomerMessageAt);
  const replyWindowEndsAt =
    replyWindow.status === "WITHIN_24H"
      ? replyWindow.standardWindowEndsAtMs
      : replyWindow.humanAgentWindowEndsAtMs;
  const replyWindowEndsLabel = replyWindowEndsAt
    ? new Intl.DateTimeFormat("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        timeZone: "Asia/Ho_Chi_Minh",
      }).format(new Date(replyWindowEndsAt))
    : "";
  const humanAgentEligible =
    isFacebookMessageConversation && replyWindow.status === "HUMAN_AGENT_ELIGIBLE";
  const replyWindowBlocked =
    isFacebookMessageConversation &&
    (replyWindow.status === "EXPIRED_7D" || replyWindow.status === "UNKNOWN");

  // Dau "Da xem" (read receipt): chi hien duoi tin Trang gui cuoi cung khi
  // moc khach doc >= moc tin Trang gui moi nhat.
  const lastAgentMessageAt = activeConv?.lastAgentMessageAt || 0;
  const lastReadAt = activeConv?.lastReadAt || 0;
  const isLastAgentSeen =
    lastAgentMessageAt > 0 && lastReadAt > 0 && lastReadAt >= lastAgentMessageAt;
  const isSeenInHeader =
    isLastAgentSeen && activeConv?.lastMessageSenderType === "AGENT";
  // Dau Da xem nam duoi tin Trang gui cuoi cung da duoc khach doc, ke ca
  // khi sau do khach da tra loi. Khong suy doan tu viec khach tra loi:
  // chi dung watermark that tu Meta.
  const seenAgentMessageId = (() => {
    if (!lastReadAt) return "";
    const seen = [...visibleConversationMessages]
      .reverse()
      .find(
        (m) =>
          m.senderType === "AGENT" &&
          new Date(m.createdAt || 0).getTime() > 0 &&
          new Date(m.createdAt || 0).getTime() <= lastReadAt
      );
    return seen?.id || "";
  })();
  // Gio xem hien duoi dung tin Trang gui cuoi cung khach da doc, ke ca
  // khi shop da gui them tin moi hon sau do (watermark van la moc xem).
  const seenTime = seenAgentMessageId && lastReadAt
    ? new Intl.DateTimeFormat("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Ho_Chi_Minh",
        }).format(
        new Date(lastReadAt)
      )
    : "";

  const profileSearchUrl = getFacebookProfileOrSearchUrl(
    activeCustomer?.fbProfileUrl || activeConv?.customerFbProfileUrl,
    activeCustomer?.name
  );

  // Don hang cua khach (giong he cot phai PosOrderRightColumn): khop
  // theo customerId truoc, roi theo SDT — dung cho muc "DON HANG GAN
  // DAY" trong menu hanh dong mobile.
  const normPhone = (p?: string) => {
    const d = (p || "").replace(/\D/g, "").replace(/^84/, "0");
    return d.length >= 9 ? d.slice(-9) : d;
  };
  const customerOrders = useMemo(() => {
    if (!activeCustomer) return [];
    const cid = activeCustomer.id;
    const phone = normPhone(activeCustomer.phone);
    const list = (orders || []).filter((o) => {
      if (cid && o.customerId && o.customerId === cid) return true;
      const op = normPhone(o.customerPhone);
      if (phone && op && phone === op) return true;
      return false;
    });
    return list.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, activeCustomer?.id, activeCustomer?.phone]);

  // Bam "Tao don" trong hoi thoai: neu khach da co don MOI (thuong la don
  // he thong tu tao khi khach gui SDT, chua co mon) thi mo don do ra de
  // them mon — khong tao don moi gay trung don o tab Don hang. Chi don
  // NEW moi tinh; don da day van chuyen thi tao moi nhu cu.
  const handleCreateOrderFromConversation = async () => {
    // Tai lai orders ngay truoc khi mo modal: don tu tao co the vua sinh
    // phia server sau khi danh sach tren may da cu. Neu van sot, server
    // tu cap nhat don NEW khi modal luu thay vi tao trung.
    await fetchOrdersPage(
      { page: 1, pageSize: 50, q: activeCustomer?.phone || activeCustomer?.name },
      { mergeOnly: true }
    );
    // Chi mo don NEW dung customerId de sua; don trung 9 so cuoi SDT
    // nhung khac khach/ho so khong duoc mo ra ghi de.
    const freshCustomerOrders = Object.values(useCrmStore.getState().ordersById)
      .filter((o) => !!activeCustomer?.id && o.customerId === activeCustomer.id)
      .sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
    const openOrder = freshCustomerOrders.find((o) => o.status === "NEW");
    if (openOrder) {
      setViewingOrder(openOrder);
      return;
    }
    setIsCreateOrderOpen(true);
  };

  // Mo menu hanh dong thi tai lai don moi nhat; khong dung danh sach cu
  // tu dau phien de tranh bo sot don tu tao vua sinh phia server.
  useEffect(() => {
    if (!isActionDrawerOpen) return;
    ordersFetchedRef.current = true;
    setOrdersLoading(true);
    fetchOrdersPage(
      { page: 1, pageSize: 50, q: activeCustomer?.phone || activeCustomer?.name },
      { mergeOnly: true }
    ).finally(() => setOrdersLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActionDrawerOpen, fetchOrdersPage]);

  // Tim kiem trong hoi thoai (menu hanh dong > Tim kiem): loc tin chua
  // tu khoa, nut len/xuong nhay toi tung ket qua + to sang bong bong.
  const chatSearchQ = chatSearchQuery.trim().toLowerCase();
  const chatSearchMatches = useMemo(
    () =>
      chatSearchQ
        ? conversationMessagesList.filter((m) => (m.content || "").toLowerCase().includes(chatSearchQ))
        : [],
    [conversationMessagesList, chatSearchQ]
  );
  const activeSearchMsg =
    chatSearchMatches.length > 0
      ? chatSearchMatches[chatSearchIdx % chatSearchMatches.length]
      : null;
  useEffect(() => {
    setChatSearchIdx(0);
  }, [chatSearchQuery]);
  useEffect(() => {
    if (!activeSearchMsg) return;
    document
      .querySelector(`[data-msg-id="${activeSearchMsg.id}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeSearchMsg]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversationMessagesList.length, selectedConversationId]);

  // Luoi an toan: neu hoi thoai dang mo chua co tin (vd duoc chon bang
  // duong khac ngoai bam danh sach), tai tin cua no. Ham trong store tu
  // chong goi trung lap / goi lai khi da co tin.
  useEffect(() => {
    if (activeConv && conversationMessagesList.length === 0) {
      void fetchConversationMessages(activeConv.id);
    }
    // Chi chay khi doi hoi thoai dang mo (khong chay lai khi tin ve).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConv?.id]);

  if (!activeConv || !activeCustomer) {
    return (
      <div
        className={`flex-1 h-full flex items-center justify-center bg-white text-[#86868B] text-sm ${
          className || ""
        }`}
      >
        Chọn một cuộc hội thoại từ danh sách bên trái
      </div>
    );
  }

  const uploadFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0 || !activeConv) return;
    // Khoa file vao hoi thoai luc chon file: tai xong du da doi khach
    // thi file van vao draft cua hoi thoai nay, khong sang khach moi.
    const uploadConversationId = activeConv.id;
    const selectedCount = files.length;
    setUploadingByConversation((prev) => ({
      ...prev,
      [uploadConversationId]: (prev[uploadConversationId] || 0) + 1,
    }));
    try {
      const formData = new FormData();
      for (let i = 0; i < files.length; i++) {
        formData.append("files", files[i]);
      }
      const res = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !Array.isArray(data.files)) {
        showToast(data?.error || "Không tải được tệp lên, chưa đính kèm tệp nào.");
        return;
      }
      if (data.files.length > 0) {
        const prev =
          useCrmStore.getState().conversationDrafts[uploadConversationId]
            ?.attachments || [];
        setConversationDraft(uploadConversationId, {
          attachments: [...prev, ...data.files],
        });
      }
      if (data.files.length < selectedCount) {
        showToast(
          `Chỉ tải lên được ${data.files.length}/${selectedCount} tệp, các tệp còn lại chưa đính kèm.`
        );
      }
    } catch (err) {
      console.error("Lỗi tải tệp lên:", err);
      showToast("Lỗi kết nối khi tải tệp lên, chưa đính kèm tệp nào.");
    } finally {
      setUploadingByConversation((prev) => ({
        ...prev,
        [uploadConversationId]: Math.max(
          0,
          (prev[uploadConversationId] || 1) - 1
        ),
      }));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (e.clipboardData.files && e.clipboardData.files.length > 0) {
      e.preventDefault();
      uploadFiles(e.clipboardData.files);
    }
  };

  const handleSelectEmoji = (emoji: string) => {
    if (!textareaRef.current) {
      setInputContent((prev) => prev + emoji);
      return;
    }
    const start = textareaRef.current.selectionStart || 0;
    const end = textareaRef.current.selectionEnd || 0;
    const updated = inputContent.slice(0, start) + emoji + inputContent.slice(end);
    setInputContent(updated);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.selectionStart = textareaRef.current.selectionEnd = start + emoji.length;
      }
    }, 10);
  };

  const handleSend = () => {
    if (!inputContent.trim() && pendingAttachments.length === 0) return;
    if (replyWindowBlocked) {
      showToast(
        replyWindow.status === "EXPIRED_7D"
          ? "Tin cuối của khách đã quá 7 ngày nên không gửi tin tự do được."
          : "Chưa xác định được tin cuối của khách. Bấm Đồng bộ rồi thử lại."
      );
      return;
    }
    if (humanAgentEligible && !humanAgentConfirmed) {
      showToast("Tick xác nhận bạn tự soạn và gửi tay trước khi gửi dạng Human Agent.");
      return;
    }
    const accepted = sendMessage(activeConv.id, inputContent, pendingAttachments, {
      asHumanAgent: humanAgentEligible,
      replyTo: replyToDraft,
    });
    // Loai chua ho tro (binh luan/Zalo co file): giu nguyen draft.
    if (!accepted) return;
    clearConversationDraft(activeConv.id);
    setIsEmojiOpen(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setInputContent(val);

    // Kích hoạt bảng gợi ý khi có ký tự '/' ở đầu hoặc sau dấu cách
    const slashMatch = val.match(/(?:^|\s)\/([a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9]*)$/);
    if (slashMatch && isQuickReplySlashEnabled && !humanAgentEligible && !replyWindowBlocked) {
      setSlashQuery(slashMatch[1]);
      setIsSlashMenuOpen(true);
      setSlashSelectedIndex(0);
    } else {
      setIsSlashMenuOpen(false);
    }
  };

  const handleSelectQuickReply = (reply: QuickReply) => {
    if (humanAgentEligible || replyWindowBlocked) {
      setIsSlashMenuOpen(false);
      showToast(
        humanAgentEligible
          ? "Quá 24 giờ chỉ gửi nội dung nhân viên tự soạn tay, không dùng mẫu trả lời nhanh."
          : "Hội thoại này hiện không gửi tin tự do được."
      );
      return;
    }
    const regex = /(?:^|\s)\/([a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9]*)$/;
    let updated = inputContent.replace(regex, (match) => {
      const prefix = match.startsWith(" ") ? " " : "";
      return prefix + reply.content;
    });

    if (!inputContent.includes("/")) {
      updated = reply.content;
    }

    setIsSlashMenuOpen(false);

    if (isQuickReplyAutoSend) {
      const accepted = sendMessage(activeConv.id, updated, pendingAttachments, {
        replyTo: replyToDraft,
      });
      if (accepted) {
        clearConversationDraft(activeConv.id);
      } else {
        setInputContent(updated);
      }
    } else {
      setInputContent(updated);
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.selectionStart = textareaRef.current.selectionEnd = updated.length;
        }
      }, 10);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Điều hướng trong menu gợi ý phím tắt '/'
    if (isSlashMenuOpen && filteredQuickReplies.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashSelectedIndex((prev) => (prev + 1) % filteredQuickReplies.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashSelectedIndex((prev) => (prev - 1 + filteredQuickReplies.length) % filteredQuickReplies.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const chosen = filteredQuickReplies[slashSelectedIndex] || filteredQuickReplies[0];
        if (chosen) {
          handleSelectQuickReply(chosen);
        }
        return;
      }
      if (e.key === "Escape") {
        setIsSlashMenuOpen(false);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Hien thi noi dung tin nhan: linkify URL (mo tab moi) + nut SDT.
  // Tach 2 luot: URL truoc (de SDT nam trong duong dan khong bi cat
  // roi khoi URL), roi SDT trong tung doan text con lai.
  const renderMessageContent = (content: string, isAgent: boolean) => {
    const phoneButton = (phoneText: string, key: string) => (
      <button
        key={key}
        onClick={(e) => {
          e.stopPropagation();
          applyDetectedPhoneToCustomer(activeCustomer.id, phoneText);
          setActiveRightTab("ORDER");
        }}
        className={`inline-flex items-center space-x-1 mx-1 px-1.5 py-0.5 rounded text-xs font-medium cursor-pointer transition-colors ${
          isAgent
            ? "bg-white/20 hover:bg-white/30 text-white underline"
            : "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
        }`}
        title="Bấm để lấy SĐT điền vào đơn hàng"
      >
        <Phone className="w-4 h-4" />
        <span>{phoneText}</span>
      </button>
    );

    const renderTextWithPhones = (text: string, keyPrefix: string) => {
      const nodes: React.ReactNode[] = [];
      const regex = new RegExp(VIETNAMESE_PHONE_REGEX);
      let lastIndex = 0;
      let match: RegExpExecArray | null;
      let k = 0;
      while ((match = regex.exec(text)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (start > lastIndex) nodes.push(text.slice(lastIndex, start));
        nodes.push(phoneButton(match[0], `${keyPrefix}-phone-${k++}`));
        lastIndex = end;
      }
      if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
      return nodes;
    };

    const parts: React.ReactNode[] = [];
    const urlRegex = /https?:\/\/[^\s]+/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let k = 0;
    while ((match = urlRegex.exec(content)) !== null) {
      const start = match.index;
      if (start > lastIndex) {
        parts.push(...renderTextWithPhones(content.slice(lastIndex, start), `t${k}`));
      }
      // Cat ky tu ket thuc khong thuoc URL (vd ")" dong ngoac "(URL)",
      // dau cau cuoi cau). Chi cat ")" khi URL khong chua "(".
      let url = match[0];
      let trailing = "";
      const tail = url.match(/^(.*?)([.,;:!?)]+)$/);
      if (tail && !(tail[2].includes(")") && tail[1].includes("("))) {
        url = tail[1];
        trailing = tail[2];
      }
      parts.push(
        <a
          key={`url-${k++}`}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          title={url}
          className={`underline break-all ${
            isAgent ? "text-white" : "text-[#0071E3]"
          }`}
        >
          {url}
        </a>
      );
      if (trailing) parts.push(trailing);
      lastIndex = start + match[0].length;
    }
    if (lastIndex < content.length) {
      parts.push(...renderTextWithPhones(content.slice(lastIndex), `t${k}`));
    }
    return parts.length > 0 ? parts : content;
  };

  return (
    <>
    <div
      className={`flex-1 h-full bg-white flex flex-col min-w-0 border-r border-[#D2D2D7] ${
        className || ""
      }`}
    >
      {/* 1. Header */}
      <div className="h-16 px-3 md:px-4 border-b border-[#D2D2D7] flex items-center justify-between shrink-0 bg-white">
        <div className="flex items-center space-x-2 md:space-x-3 min-w-0">
          {/* Nut quay lai danh sach — chi hien tren dien thoai */}
          {onBackToList && (
            <button
              type="button"
              onClick={onBackToList}
              className="md:hidden w-11 h-11 -ml-2 flex items-center justify-center rounded-full text-[#424245] hover:bg-[#F5F5F7] active:scale-95 cursor-pointer shrink-0"
              title="Quay lại danh sách"
              aria-label="Quay lại danh sách"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {/* Badge so tin chua doc cua hoi thoai (kieu Pancake, chi mobile) */}
          {activeConv.unreadCount > 0 && (
            <span
              className="md:hidden w-6 h-6 shrink-0 rounded-full bg-[#0071E3] text-white text-xs font-semibold flex items-center justify-center tabular-nums"
              title={`${activeConv.unreadCount} tin chưa đọc`}
            >
              {activeConv.unreadCount > 9 ? "9+" : activeConv.unreadCount}
            </span>
          )}
          <CustomerAvatar
            name={activeCustomer.name}
            avatar={activeCustomer.avatar}
            customerId={activeCustomer.id}
            fbProfileUrl={profileSearchUrl}
            channelId={activeConv.channelId}
            sizeClassName="w-9 h-9"
            iconSizeClassName="w-3 h-3"
            showBadge={true}
            clickable={true}
          />
          <div className="min-w-0 leading-tight">
            <h3 className="text-sm font-medium text-[#1D1D1F] truncate">
              {activeCustomer.name}
            </h3>
            {/* Mobile kieu Pancake: dong trang thai "Da xem luc HH:MM"
                (neu khach da xem tin Trang gui cuoi); chua xem thi hien
                kenh. Desktop giu dong mo ta cu. */}
            <span className="text-xs text-[#6E6E73] block truncate mt-0.5 md:hidden">
              {isSeenInHeader
                ? `✓✓ Đã xem lúc ${seenTime}`
                : isComment
                  ? "Bình luận trên bài viết"
                  : activeConv.channelName || "Facebook Messenger"}
            </span>
            <span className="text-xs text-[#6E6E73] hidden md:block truncate mt-0.5">
              {isComment
                ? `Bình luận trên bài viết • ${activeConv.channelName || "Facebook"}`
                : `Chỉ định cuộc trò chuyện này • ${activeConv.channelName || "Facebook Messenger"}`}
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {/* Nut Tao don o header da bo tren mobile (man 2 theo mau
              Pancake: Tao don nam trong menu hanh dong); desktop dung
              cot phai "Tao don POS" nen khong can nut nay. */}
          <button
            onClick={() => toggleConversationReadStatus(activeConv.id, false)}
            className="hidden md:flex h-11 w-11 md:h-9 md:w-auto md:px-3.5 text-sm font-medium text-[#424245] hover:text-[#1D1D1F] bg-white hover:bg-white border border-[#D2D2D7] rounded-full items-center justify-center md:justify-start space-x-1.5 cursor-pointer transition-all active:scale-[0.98]"
            title="Đánh dấu cuộc trò chuyện này là Chưa đọc để theo dõi sau"
          >
            <Mail className="w-4 h-4 text-[#6E6E73]" />
            <span className="hidden md:inline">Đánh dấu chưa đọc</span>
          </button>
          {/* 3 icon header (chi mobile): goi (tel: that), the (that),
              menu mo drawer hanh dong. Nut ghi chu da bo 03/12 (dinh
              chinh: chi giu chuc nang co ban cua app web; ghi chu xem
              trong muc "Thong tin khach hang" cua drawer). */}
          <div className="flex md:hidden items-center shrink-0">
            {activeCustomer.phone ? (
              <a
                href={`tel:${activeCustomer.phone}`}
                className="w-10 h-10 flex items-center justify-center rounded-full text-[#22C55E] active:bg-[#F5F5F7] cursor-pointer"
                title={`Gọi ${activeCustomer.phone}`}
                aria-label="Gọi khách hàng"
              >
                <Phone className="w-5 h-5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => showToast("Khách chưa có số điện thoại")}
                className="w-10 h-10 flex items-center justify-center rounded-full text-[#22C55E] active:bg-[#F5F5F7] cursor-pointer"
                title="Gọi khách hàng"
                aria-label="Gọi khách hàng"
              >
                <Phone className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileTagsOpen((v) => !v)}
              className={`w-10 h-10 flex items-center justify-center rounded-full active:bg-[#F5F5F7] cursor-pointer ${mobileTagsOpen ? "text-[#0071E3] bg-[#E8F1FC]" : "text-[#424245]"}`}
              title="Gắn thẻ cho hội thoại"
              aria-label="Gắn thẻ"
              aria-expanded={mobileTagsOpen}
            >
              <Tag className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setIsActionDrawerOpen(true)}
              className="w-10 h-10 flex items-center justify-center rounded-full text-[#424245] active:bg-[#F5F5F7] cursor-pointer"
              title="Menu hành động"
              aria-label="Menu hành động"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Thanh tim kiem trong hoi thoai (mo tu menu hanh dong, chi mobile) */}
      {chatSearchOpen && (
        <div className="md:hidden shrink-0 px-3 py-2 bg-white border-b border-[#D2D2D7] flex items-center gap-1.5">
          <Search className="w-4 h-4 text-[#6E6E73] shrink-0" />
          <input
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            placeholder="Tìm trong hội thoại"
            autoFocus
            className="flex-1 min-w-0 h-9 px-1 text-sm outline-none text-[#1D1D1F] placeholder-[#86868B]"
          />
          <span className="text-xs text-[#6E6E73] tabular-nums shrink-0">
            {chatSearchMatches.length > 0
              ? `${(chatSearchIdx % chatSearchMatches.length) + 1}/${chatSearchMatches.length}`
              : "0 kết quả"}
          </span>
          <button
            type="button"
            onClick={() => setChatSearchIdx((i) => (i - 1 + chatSearchMatches.length) % Math.max(1, chatSearchMatches.length))}
            disabled={chatSearchMatches.length === 0}
            className="w-8 h-8 flex items-center justify-center rounded-full text-[#424245] disabled:text-[#D2D2D7] cursor-pointer"
            title="Kết quả trước"
            aria-label="Kết quả trước"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setChatSearchIdx((i) => (i + 1) % Math.max(1, chatSearchMatches.length))}
            disabled={chatSearchMatches.length === 0}
            className="w-8 h-8 flex items-center justify-center rounded-full text-[#424245] disabled:text-[#D2D2D7] cursor-pointer"
            title="Kết quả sau"
            aria-label="Kết quả sau"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setChatSearchOpen(false);
              setChatSearchQuery("");
            }}
            className="w-8 h-8 flex items-center justify-center rounded-full text-[#424245] cursor-pointer"
            title="Đóng tìm kiếm"
            aria-label="Đóng tìm kiếm"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Context Tag — an tren dien thoai de danh cho cho tin nhan */}
      <div className="px-4 py-2 bg-[#F5F5F7] border-b border-[#D2D2D7] hidden md:flex items-center justify-between text-xs text-[#6E6E73]">
        <div className="flex items-center space-x-2 truncate">
          <div className="w-2 h-2 rounded-full bg-[#0071E3] shrink-0"></div>
          {isComment ? (
            <>
              <span className="font-medium text-[#1D1D1F] flex items-center gap-1.5 whitespace-nowrap shrink-0">
                <MessageSquare className="w-3.5 h-3.5 text-[#0071E3]" />
                Bình luận trên bài viết
              </span>
              {activeConv.adInfo?.title && (
                <span className="truncate text-xs text-[#86868B]">({activeConv.adInfo.title})</span>
              )}
            </>
          ) : (
            <>
              <span className="font-medium text-[#1D1D1F]">Chat trong Messenger</span>
              <span className="truncate text-xs text-[#86868B]">
                (Kết nối trực tiếp Meta Graph API v21.0)
              </span>
            </>
          )}
        </div>
      </div>

      {/* 2b. Khoi nguon — bai viet/video quang cao ma tin nhan/binh luan
          xuat phat tu do. Hien khi hoi thoai co thong tin nguon (binh luan
          luon co; tin nhan Messenger chi hien khi co du lieu nguon, khong
          bia nguon). Bam "Xem bài viết" mo bai goc tren Facebook. */}
      {activeConv.adInfo?.url && (
        <div className="px-4 py-2.5 bg-white border-b border-[#D2D2D7] flex items-center gap-3">
          {activeConv.adInfo.thumbnail ? (
            <img
              src={activeConv.adInfo.thumbnail}
              alt=""
              className="w-11 h-11 rounded-lg object-cover shrink-0 bg-[#F5F5F7]"
            />
          ) : (
            <span className="w-11 h-11 rounded-lg bg-[#F5F5F7] flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5 text-[#86868B]" />
            </span>
          )}
          <div className="min-w-0 flex-1 leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#E8F1FC] text-[#0071E3] font-medium whitespace-nowrap">
                Nguồn: {sourceTypeLabel}
              </span>
              <span className="text-xs text-[#86868B] truncate">
                {isAdComment
                  ? [activeConv.adInfo.adNames?.[0], activeConv.adInfo.campaignNames?.[0]]
                      .filter(Boolean)
                      .join(" • ") || "Bài quảng cáo có bình luận này"
                  : isComment
                    ? "Bài viết có bình luận này"
                    : "Tin nhắn đến từ bài viết này"}
              </span>
            </div>
            <p className="text-sm text-[#1D1D1F] truncate mt-1">
              {activeConv.adInfo.title || "Bài viết trên Facebook"}
            </p>
          </div>
          <a
            href={safeFacebookUrl(activeConv.adInfo.url) || undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 flex items-center gap-1 text-xs font-medium text-[#0071E3] hover:underline cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Xem bài viết</span>
          </a>
        </div>
      )}

      {/* 3. Messages Stream — nen xam nhat + bong bong khach trang tren
          mobile kieu Pancake; desktop giu nguyen. */}
      <div className="flex-1 min-h-0 p-4 overflow-y-auto space-y-3 bg-white max-md:bg-[#EFEFEF]">
        {visibleConversationMessages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-[#86868B]">
            Chưa có tin nhắn trong cuộc trò chuyện này
          </div>
        ) : (
          visibleConversationMessages.map((msg, msgIdx) => {
            const isAgent = msg.senderType === "AGENT";
            const isLastMessage = msgIdx === visibleConversationMessages.length - 1;
            // Tooltip ngay gio khi di chuot toi tin: uu tien createdAt that,
            // neu chua co thi ghep gio "HH:MM" voi ngay cua TIN CUOI
            // (lastMessageAt) — khong dung updatedAt vi updatedAt bi day
            // len moi lan dong bo/ghi.
            const msgDate = resolveMessageDate(msg, activeConv.lastMessageAt || activeConv.updatedAt);
            const msgTimeTip = msgDate ? formatMessageTooltip(msgDate) : "";
            // Tin he thong Meta bao Trang dang tra loi binh luan: hien
            // dang the he thong o giua (khong phai bong bong chat), kem
            // link "Xem bình luận" bam duoc toi binh luan goc.
            const isSpxSystemEvent =
              msg.senderType === "SYSTEM" &&
              String(msg.id).startsWith("spx_event_");
            if (isSpxSystemEvent) {
              return (
                <div
                  key={msg.id}
                  data-msg-bubble="true"
                  data-spx-system-event="true"
                  title={msgTimeTip}
                  className="flex justify-center my-1"
                >
                  <div className="max-w-[85%] rounded-[18px] bg-[#F5F5F7] border border-[#D2D2D7] px-3.5 py-2.5 text-center">
                    <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#6E6E73]">
                      <Truck className="w-3.5 h-3.5 shrink-0" />
                      <span>Cập nhật vận chuyển</span>
                    </div>
                    <div className="mt-1 text-sm text-[#1D1D1F]">
                      {String(msg.content || "").replace(
                        /^Cập nhật vận chuyển:\s*/,
                        ""
                      )}
                    </div>
                    {msgDate && (
                      <div className="mt-1 text-[10px] text-[#86868B] tabular-nums">
                        {formatMessageTooltip(msgDate)}
                      </div>
                    )}
                  </div>
                </div>
              );
            }
            const commentNoticeUrl = parseCommentReplyNotice(msg.content || "");
            if (commentNoticeUrl) {
              return (
                <div
                  key={msg.id}
                  data-msg-bubble="true"
                  title={msgTimeTip}
                  className="flex justify-center my-1"
                >
                  <div className="max-w-[85%] rounded-[18px] bg-[#F5F5F7] border border-[#D2D2D7] px-3.5 py-2.5 text-center">
                    <div className="flex items-center justify-center gap-1.5 text-xs text-[#6E6E73]">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Bạn đang phản hồi bình luận của người dùng về bài viết
                        trên Trang của mình.
                      </span>
                    </div>
                    <a
                      href={safeFacebookUrl(commentNoticeUrl) || undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={commentNoticeUrl}
                      className="mt-1.5 inline-flex items-center gap-1 text-sm font-medium text-[#0071E3] hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Xem bình luận
                    </a>
                    {msg.timestamp && (
                      <div className="mt-1 text-[10px] text-[#86868B] tabular-nums">
                        {msg.timestamp}
                      </div>
                    )}
                  </div>
                </div>
              );
            }
            return (
              <div
                key={msg.id}
                data-msg-bubble="true"
                data-msg-id={msg.id}
                onClick={() =>
                  setActiveTooltipMsgId(activeTooltipMsgId === msg.id ? null : msg.id)
                }
                className={`group/msg relative flex items-end gap-2 ${isAgent ? "justify-end" : "justify-start"}`}
              >
                {!isAgent && (
                  <CustomerAvatar
                    name={activeCustomer.name}
                    avatar={activeCustomer.avatar}
                    fbProfileUrl={profileSearchUrl}
                    channelId={activeConv.channelId}
                    sizeClassName="w-7 h-7"
                    showBadge={false}
                    // Khong mo tab Facebook khi cham avatar trong dong tin
                    // (no chan tap hien tooltip ngay gio tren mobile).
                    clickable={false}
                  />
                )}

                {/* Nút Thả Cảm xúc nhanh (chuẩn Messenger) */}
                <div
                  data-reaction-container="true"
                  // An tren dien thoai: nut nay vo hinh khi khong co hover
                  // nhung van chiem cho va chan tap hien tooltip ngay gio.
                  // Tha cam xuc tren mobile hien chua mo duoc (khong co
                  // cach nao bam vao nut vo hinh) nen an han di.
                  className={`md:opacity-0 md:group-hover/msg:opacity-100 transition-opacity flex items-center shrink-0 self-center ${
                    activeReactionMsgId === msg.id ? "!opacity-100" : ""
                  } ${isAgent ? "order-first mr-1" : "order-last ml-1"}`}
                >
                  {!isAgent && !isComment && activeConv.id.startsWith("fb_conv_") && msg.externalMsgId && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setReplyToDraft({
                          messageId: msg.id,
                          externalMsgId: msg.externalMsgId!,
                          content: msg.content || "[Tin nhắn]",
                          senderName: msg.senderName || activeCustomer.name,
                        });
                        setTimeout(() => textareaRef.current?.focus(), 10);
                      }}
                      className="w-9 h-9 flex items-center justify-center rounded-full text-[#86868B] hover:text-[#0071E3] hover:bg-[#E8F1FC] cursor-pointer transition-colors"
                      title="Trả lời trích dẫn tin này"
                      aria-label="Trả lời trích dẫn tin này"
                    >
                      <Reply className="w-4 h-4" />
                    </button>
                  )}
                  <div className="relative group/react hidden md:block">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveReactionMsgId(activeReactionMsgId === msg.id ? null : msg.id);
                      }}
                      className="w-9 h-9 flex items-center justify-center rounded-full text-[#86868B] hover:text-[#424245] hover:bg-[#F5F5F7] cursor-pointer transition-colors"
                      title="Thả cảm xúc (Bấm để chọn)"
                    >
                      <Smile className="w-4 h-4" />
                    </button>

                    {/* Thanh Emoji Reactions nổi lên khi hover HOẶC khi click nút Smile */}
                    <div
                      className={`absolute bottom-full pb-2 left-1/2 -translate-x-1/2 z-30 ${
                        activeReactionMsgId === msg.id
                          ? "flex"
                          : "hidden group-hover/react:flex"
                      }`}
                    >
                      <div className="flex items-center space-x-1 p-1 bg-white rounded-full shadow-lg border border-[#D2D2D7] animate-in fade-in zoom-in-95 duration-150">
                        {["👍", "❤️", "😂", "😮", "😢", "😡"].map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleMessageReaction(activeConv.id, msg.id, emoji);
                              setActiveReactionMsgId(null);
                            }}
                            className="w-7 h-7 flex items-center justify-center text-sm rounded-full hover:bg-[#F5F5F7] hover:scale-125 active:scale-95 transition-all cursor-pointer"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className={`relative flex flex-col ${isAgent ? "items-end" : "items-start"} max-w-[75%] min-w-0`}>
                  {/* Tooltip ngay gio khi di chuot toi tin nhan (kieu Pancake).
                      Tren dien thoai khong co hover nen CHAM vao tin cung hien
                      (activeTooltipMsgId); bam lai / bam tin khac thi tat. */}
                  {msgTimeTip && (
                    <div
                      className={`pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#1D1D1F] px-2 py-1 text-[11px] font-normal text-white shadow-lg transition-opacity duration-150 ${
                        activeTooltipMsgId === msg.id
                          ? "opacity-100"
                          : "opacity-0 group-hover/msg:opacity-100"
                      }`}
                    >
                      {msgTimeTip}
                    </div>
                  )}
                  {msg.replyTo && (
                    <div
                      className={`mb-1 max-w-full rounded-[16px] px-3 py-2 text-xs leading-snug ${
                        isAgent
                          ? "bg-[#E8F1FC] text-[#424245]"
                          : "bg-[#E9E9EB] max-md:bg-white/80 text-[#424245]"
                      }`}
                    >
                      <div className="font-medium text-[#6E6E73] truncate">
                        {msg.replyTo.senderName || "Tin được trích dẫn"}
                      </div>
                      <div className="line-clamp-2 break-words">{msg.replyTo.content}</div>
                    </div>
                  )}
                  {/* File / Hình ảnh / Sticker đính kèm */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className={`space-y-1.5 my-1 flex flex-col ${isAgent ? "items-end" : "items-start"}`}>
                      {msg.attachments.map((att, attIdx) => {
                        if (att.type === "STICKER") {
                          return (
                            <div key={attIdx} className="my-1">
                              <img
                                src={att.url}
                                alt="Sticker"
                                className="w-16 h-16 object-contain hover:scale-105 transition-transform select-none"
                                loading="lazy"
                              />
                            </div>
                          );
                        }

                        const safeUrl = getSafeAttachmentUrl(att.url);
                        const isSafe = safeUrl !== "#";

                        if (isAudioAttachment(att)) {
                          return (
                            <AudioAttachmentPlayer
                              key={attIdx}
                              messageId={msg.id}
                              attachment={att}
                              attachmentIndex={attIdx}
                              isAgent={isAgent}
                            />
                          );
                        }

                        if (att.type === "IMAGE") {
                          return (
                            <a
                              key={attIdx}
                              href={isSafe ? safeUrl : undefined}
                              target={isSafe ? "_blank" : undefined}
                              rel="noopener noreferrer"
                              className="block rounded-[18px] overflow-hidden border border-black/10 hover:opacity-95 transition-opacity max-w-[280px] shadow-none group/img"
                              title={isSafe ? "Bấm để xem ảnh phóng to" : "Ảnh không an toàn"}
                            >
                              <img
                                src={isSafe ? safeUrl : ""}
                                alt={att.name || "Hình ảnh"}
                                className="max-w-[280px] max-h-[300px] object-cover group-hover/img:scale-[1.02] transition-transform"
                                loading="lazy"
                              />
                            </a>
                          );
                        }

                        if (att.type === "VIDEO") {
                          return (
                            <video
                              key={attIdx}
                              src={isSafe ? safeUrl : undefined}
                              controls
                              className="max-w-[280px] rounded-[18px] border border-black/10 shadow-none"
                            />
                          );
                        }

                        return (
                          <a
                            key={attIdx}
                            href={isSafe ? safeUrl : undefined}
                            target={isSafe ? "_blank" : undefined}
                            rel="noopener noreferrer"
                            download={isSafe ? att.name : undefined}
                            className={`flex items-center space-x-2.5 p-2.5 rounded-[18px] border transition-colors max-w-[280px] shadow-none ${
                              isAgent
                                ? "bg-[#0071E3]/80 border-[#0071E3]/40 text-white hover:bg-[#0077ED]"
                                : "bg-white border-[#D2D2D7] text-[#1D1D1F] hover:bg-[#F5F5F7]"
                            }`}
                          >
                            <FileText className="w-5 h-5 shrink-0 opacity-80" />
                            <div className="min-w-0 flex-1 truncate">
                              <div className="text-xs font-medium truncate">{att.name || "Tệp đính kèm"}</div>
                              <div className="text-xs opacity-70">
                                {att.size ? `${(att.size / 1024).toFixed(1)} KB` : "Tải xuống"}
                              </div>
                            </div>
                          </a>
                        );
                      })}
                    </div>
                  )}

                  {/* Nội dung tin nhắn văn bản */}
                  {(!msg.attachments ||
                    msg.attachments.length === 0 ||
                    (msg.content !== "[Hình ảnh]" &&
                      msg.content !== "[Nhãn dán]" &&
                      msg.content !== "[Video]" &&
                      msg.content !== "[Tin nhắn thoại]" &&
                      msg.content !== "[File âm thanh]" &&
                      msg.content !== "[Tệp đính kèm]" &&
                      msg.content !== "(Tệp hoặc hình ảnh đính kèm)" &&
                      msg.content !== "Tin nhắn Facebook")) &&
                    msg.content && (
                      <div
                        className={`px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-all ${
                          isAgent
                            ? "bg-[#0071E3] text-white rounded-[20px] rounded-br-xs font-normal"
                            : "bg-[#F5F5F7] max-md:bg-white text-[#1D1D1F] rounded-[20px] rounded-bl-xs font-normal"
                        } ${activeSearchMsg?.id === msg.id ? " ring-2 ring-[#0071E3]" : ""} ${msg.sendStatus === "sending" ? "opacity-70" : ""} ${msg.sendStatus === "failed" ? "ring-1 ring-rose-400" : ""}`}
                      >
                        {renderMessageContent(msg.content, isAgent)}
                      </div>
                    )}

                  {/* Huy hiệu Cảm xúc đã thả (Reactions) */}
                  {msg.reactions && msg.reactions.length > 0 && (
                    <div
                      className={`flex items-center space-x-1 -mt-2 z-10 ${
                        isAgent ? "self-end pr-1" : "self-start pl-1"
                      }`}
                    >
                      {msg.reactions.map((r, rIdx) => (
                        <button
                          key={rIdx}
                          type="button"
                          onClick={() => toggleMessageReaction(activeConv.id, msg.id, r.emoji)}
                          className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full bg-white shadow-none border border-[#D2D2D7] hover:scale-110 active:scale-95 transition-all text-xs cursor-pointer select-none"
                          title={`Thả bởi: ${r.users.join(", ")} (Bấm để gỡ)`}
                        >
                          <span className="flex w-5 h-5 items-center justify-center text-xs leading-none overflow-hidden shrink-0">{r.emoji}</span>
                          {r.count > 1 && (
                            <span className="text-xs text-[#6E6E73] font-semibold tabular-nums">
                              {r.count}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {msg.sendStatus === "sending" && (
                    <div className="flex items-center gap-1 mt-1 px-1 text-[11px] text-[#86868B]" role="status">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Đang gửi…</span>
                    </div>
                  )}
                  {msg.sendStatus === "partial" && (
                    <div className="flex items-center gap-2 mt-1 px-1 text-[11px] text-amber-700" role="alert">
                      <span>{msg.sendError || "Một số tệp chưa gửi được."}</span>
                      {!msg.sendUncertain && (
                        <button
                          type="button"
                          onClick={() => retrySendMessage(activeConv.id, msg.id)}
                          className="font-medium underline underline-offset-2 cursor-pointer hover:text-amber-800"
                        >
                          Gửi lại tệp chưa gửi
                        </button>
                      )}
                    </div>
                  )}
                  {msg.sendStatus === "failed" && (
                    <div className="flex items-center gap-2 mt-1 px-1 text-[11px] text-rose-600" role="alert">
                      <span>Gửi lỗi{msg.sendError ? `: ${msg.sendError}` : ""}</span>
                      {!msg.sendUncertain && (
                        <button
                          type="button"
                          onClick={() => retrySendMessage(activeConv.id, msg.id)}
                          className="font-medium underline underline-offset-2 cursor-pointer hover:text-rose-700"
                        >
                          Thử lại
                        </button>
                      )}
                    </div>
                  )}
                  {(isLastMessage || msg.id === seenAgentMessageId) && (
                    <div className="flex items-center space-x-1 mt-1 px-1 text-[10px] text-[#86868B] tabular-nums">
                      {isLastMessage && <span>{msg.timestamp}</span>}
                      {isAgent && msg.id === seenAgentMessageId ? (
                        <span className="inline-flex items-center gap-1 text-[#6E6E73] font-medium" title={`${activeCustomer.name} đã xem lúc ${seenTime}`}>
                          <CustomerAvatar
                            name={activeCustomer.name}
                            avatar={activeCustomer.avatar}
                            customerId={activeCustomer.id}
                            channelId={activeConv.channelId}
                            sizeClassName="w-4 h-4"
                            iconSizeClassName="w-2 h-2"
                            showBadge={false}
                            clickable={false}
                          />
                          <span>Đã xem {seenTime}</span>
                        </span>
                      ) : (
                        isAgent && (
                          <span className="inline-flex items-center text-[#6E6E73] font-medium" title="Đã chuyển đến khách hàng">
                            <CheckCheck className="w-3.5 h-3.5" />
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 4. Quick Tags Bar — desktop luon hien; mobile an mac dinh, chi
          hien khi bam icon the o header (man 2). */}
      <div className={`px-4 py-2 border-t border-[#D2D2D7] bg-white items-center space-x-1.5 overflow-x-auto ${mobileTagsOpen ? "flex" : "hidden"} md:flex`}>
        <span className="text-xs font-medium text-[#6E6E73] shrink-0 mr-1">Thẻ:</span>
        {tags.map((tag) => {
          const isActive = activeConv.tagIds?.includes(tag.id);
          return (
            <button
              key={tag.id}
              type="button"
              aria-pressed={!!isActive}
              onClick={() => toggleTagOnConversation(activeConv.id, tag.id)}
              className={`px-3 py-2 rounded-md text-sm font-medium active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shrink-0 border ${
                isActive
                  ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                  : "bg-[#F5F5F7] hover:bg-zinc-200/70 text-[#424245] border-transparent"
              }`}
            >
              {tag.name}
            </button>
          );
        })}
        <a
          href="https://business.facebook.com/"
          target="_blank"
          rel="noreferrer"
          title="Meta không cấp API bật/tắt Meta Business Agent cho Trang Messenger. Mở Meta Business Suite → Tất cả công cụ → Meta Business Agent để bật/tắt toàn Trang."
          className="ml-auto px-3 py-2 rounded-md text-sm font-medium active:scale-[0.98] transition-all cursor-pointer shrink-0 border bg-[#F5F5F7] hover:bg-zinc-200/70 text-[#424245] border-transparent inline-flex items-center gap-1.5"
        >
          Meta Business Agent
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Staged attachments preview bar */}
      {pendingAttachments.length > 0 && (
        <div className="px-4 py-2 border-t border-zinc-100 bg-[#F5F5F7] flex items-center space-x-2 overflow-x-auto">
          {pendingAttachments.map((att, idx) => (
            <div
              key={idx}
              className="relative group shrink-0 w-16 h-16 rounded-[18px] overflow-hidden border border-[#D2D2D7] bg-white flex items-center justify-center shadow-none"
            >
              {att.type === "IMAGE" || att.type === "STICKER" ? (
                <img src={att.url} alt={att.name || "Upload"} className="w-full h-full object-cover" />
              ) : (
                <div className="p-1 text-center">
                  <FileText className="w-5 h-5 text-[#86868B] mx-auto" />
                  <div className="text-xs truncate max-w-[50px] text-[#6E6E73] mt-0.5">{att.name}</div>
                </div>
              )}
              <button
                type="button"
                onClick={() => setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))}
                className="absolute top-1 right-1 bg-zinc-800/80 hover:bg-rose-600 text-white rounded-full p-0.5 transition-colors cursor-pointer shadow-none"
                title="Xóa tệp này"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          {isUploading && (
            <div className="w-16 h-16 rounded-[18px] border border-dashed border-zinc-300 flex items-center justify-center text-[#86868B] bg-white">
              <Loader2 className="w-5 h-5 animate-spin text-[#424245]" />
            </div>
          )}
        </div>
      )}

      {isComment ? (
        <div className="p-3 border-t border-[#D2D2D7] bg-white">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setCommentReplyMode("public")} className={`h-8 px-3 rounded-full text-sm font-medium cursor-pointer ${commentReplyMode === "public" ? "bg-[#0071E3] text-white" : "bg-[#F5F5F7] text-[#424245]"}`}>Trả lời công khai</button>
            <button type="button" onClick={() => setCommentReplyMode("private")} className={`h-8 px-3 rounded-full text-sm font-medium cursor-pointer ${commentReplyMode === "private" ? "bg-[#0071E3] text-white" : "bg-[#F5F5F7] text-[#424245]"}`}>Nhắn riêng</button>
            <span className="text-xs text-[#6E6E73]">{commentReplyMode === "private" ? "Meta chỉ cho 1 tin nhắn riêng trong 7 ngày từ bình luận." : "Trả lời dưới bình luận của khách này."}</span>
            {activeConv.adInfo?.url && (
              <a href={safeFacebookUrl(activeConv.adInfo.url) || undefined} target="_blank" rel="noopener noreferrer" className="ml-auto text-sm text-[#0071E3] inline-flex items-center gap-1">Xem bài <ExternalLink className="w-3.5 h-3.5" /></a>
            )}
          </div>
          <div className="flex items-end gap-1.5">
            <textarea
              ref={textareaRef}
              rows={2}
              value={inputContent}
              onChange={handleInputChange}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (!inputContent.trim()) return;
                  const accepted = sendMessage(activeConv.id, inputContent, [], { commentReplyMode });
                  if (accepted) clearConversationDraft(activeConv.id);
                }
              }}
              aria-label={commentReplyMode === "private" ? "Nhắn riêng cho khách bình luận" : "Trả lời bình luận"}
              placeholder={commentReplyMode === "private" ? "Nhắn riêng cho khách này..." : "Trả lời bình luận của khách này..."}
              className="flex-1 min-h-11 px-3.5 py-2.5 text-sm border border-[#D2D2D7] rounded-[18px] bg-[#F5F5F7] focus:bg-white focus:outline-hidden focus:border-zinc-400 text-[#1D1D1F] placeholder-zinc-400 resize-none leading-normal"
            />
            <button
              type="button"
              aria-label="Gửi trả lời bình luận"
              disabled={!inputContent.trim()}
              onClick={() => {
                const accepted = sendMessage(activeConv.id, inputContent, [], { commentReplyMode });
                if (accepted) clearConversationDraft(activeConv.id);
              }}
              className="w-11 h-11 md:w-10 md:h-10 bg-[#0071E3] hover:bg-[#0077ED] disabled:bg-[#D2D2D7] text-white rounded-full flex items-center justify-center cursor-pointer shrink-0 mb-0.5"
            >
              <Send className="w-5 h-5 md:w-4 md:h-4" />
            </button>
          </div>
        </div>
      ) : (
      <div className="relative p-3 border-t border-[#D2D2D7] bg-white">
        {/* Menu gợi ý trả lời nhanh gõ '/' chuẩn Pancake */}
        <QuickReplySlashMenu
          isOpen={isSlashMenuOpen}
          query={slashQuery}
          quickReplies={quickReplies}
          selectedIndex={slashSelectedIndex}
          onSelect={handleSelectQuickReply}
          onClose={() => setIsSlashMenuOpen(false)}
        />

        {/* Emoji Popover */}
        <EmojiPickerPopover
          isOpen={isEmojiOpen}
          onClose={() => setIsEmojiOpen(false)}
          onSelectEmoji={handleSelectEmoji}
        />

        {/* Hidden File Inputs */}
        <input
          type="file"
          ref={fileInputRef}
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          type="file"
          ref={imageInputRef}
          multiple
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {replyToDraft && (
          <div className="mb-2 flex items-start gap-2 rounded-[14px] bg-[#F5F5F7] border border-[#D2D2D7] px-3 py-2">
            <Reply className="mt-0.5 w-4 h-4 shrink-0 text-[#0071E3]" />
            <div className="min-w-0 flex-1 leading-snug">
              <div className="text-xs font-medium text-[#424245] truncate">
                Trả lời {replyToDraft.senderName || activeCustomer.name}
              </div>
              <div className="text-xs text-[#6E6E73] line-clamp-2 break-words">
                {replyToDraft.content}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReplyToDraft(undefined)}
              className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full text-[#6E6E73] hover:bg-white hover:text-[#1D1D1F] cursor-pointer"
              title="Hủy trích dẫn"
              aria-label="Hủy trích dẫn"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {isFacebookMessageConversation && (
          <div
            className={`mb-2 rounded-[14px] border px-3 py-2 text-xs leading-relaxed ${
              replyWindow.status === "WITHIN_24H"
                ? "border-[#B9D9F8] bg-[#EAF4FE] text-[#174A7C]"
                : humanAgentEligible
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
            role="status"
          >
            {replyWindow.status === "WITHIN_24H" && (
              <span>
                Còn trong cửa sổ 24 giờ của Meta
                {replyWindowEndsLabel ? `, đến ${replyWindowEndsLabel}` : ""}. Gửi tin thường được.
              </span>
            )}
            {humanAgentEligible && (
              <div className="space-y-1.5">
                <p>
                  Khách đã nhắn quá 24 giờ, còn trong cửa sổ Human Agent 7 ngày
                  {replyWindowEndsLabel ? ` đến ${replyWindowEndsLabel}` : ""}. Chỉ nhân viên tự soạn/gửi tay nội dung liên quan yêu cầu của khách; không dùng AI, tự động, quảng cáo hay báo giá hàng loạt.
                </p>
                <label className="flex items-start gap-2 cursor-pointer select-none font-medium">
                  <input
                    type="checkbox"
                    checked={humanAgentConfirmed}
                    onChange={(e) => setHumanAgentConfirmed(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#0071E3] cursor-pointer"
                  />
                  <span>Tôi tự soạn và gửi tay tin này cho khách</span>
                </label>
              </div>
            )}
            {replyWindow.status === "EXPIRED_7D" && (
              <span>
                Tin cuối của khách đã quá 7 ngày nên không gửi tin tự do được. Cần khách nhắn lại, dùng mẫu Utility đã duyệt, hoặc quảng cáo/tin marketing đúng điều kiện.
              </span>
            )}
            {replyWindow.status === "UNKNOWN" && (
              <span>
                Chưa xác định được tin cuối của khách nên chưa gửi. Bấm Đồng bộ để cập nhật hội thoại rồi thử lại.
              </span>
            )}
          </div>
        )}

        <div className="flex items-end space-x-1.5">
          {/* Nut "+" tron xam kieu Pancake (chi mobile): dinh kem tep */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="md:hidden w-10 h-10 mb-0.5 shrink-0 flex items-center justify-center rounded-full bg-[#E4E4E7] hover:bg-[#D4D4D8] text-[#424245] transition-colors cursor-pointer"
            title="Đính kèm tệp tin"
            aria-label="Đính kèm tệp tin"
          >
            <Plus className="w-5 h-5" />
          </button>

          {/* Action buttons (Ảnh, File, Emoji) — chi desktop */}
          <div className="hidden md:flex items-center space-x-0.5 pb-1 text-[#6E6E73]">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={isUploading}
              className="w-11 h-11 md:w-9 md:h-9 flex items-center justify-center hover:bg-[#F5F5F7] hover:text-[#1D1D1F] rounded-full transition-colors cursor-pointer"
              title="Gửi hình ảnh"
            >
              <ImageIcon className="w-5 h-5 md:w-4 md:h-4" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="w-11 h-11 md:w-9 md:h-9 flex items-center justify-center hover:bg-[#F5F5F7] hover:text-[#1D1D1F] rounded-full transition-colors cursor-pointer"
              title="Đính kèm tệp tin"
            >
              <Paperclip className="w-5 h-5 md:w-4 md:h-4" />
            </button>

            <button
              type="button"
              data-emoji-trigger="true"
              onClick={() => setIsEmojiOpen(!isEmojiOpen)}
              className={`w-11 h-11 md:w-9 md:h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                isEmojiOpen ? "bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] font-medium" : "hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
              }`}
              title="Chọn biểu tượng cảm xúc (Emoji)"
            >
              <Smile className="w-5 h-5 md:w-4 md:h-4" />
            </button>
          </div>

          {/* Input Textarea — bo tron tron tren mobile kieu Pancake */}
          <textarea
            ref={textareaRef}
            rows={2}
            value={inputContent}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            aria-label="Nhập tin nhắn"
            placeholder="Nhập tin nhắn (Gõ '/' để chọn mẫu nhanh)..."
            className="flex-1 min-h-11 px-3.5 py-2.5 text-sm border border-[#D2D2D7] rounded-[18px] max-md:rounded-full bg-[#F5F5F7] focus:bg-white focus:outline-hidden focus:border-zinc-400 text-[#1D1D1F] placeholder-zinc-400 resize-none leading-normal transition-all"
          />

          {/* Icon anh + icon menu kieu Pancake (chi mobile, sau o nhap) */}
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={isUploading}
            className="md:hidden w-10 h-10 mb-0.5 shrink-0 flex items-center justify-center rounded-full text-[#6E6E73] active:bg-[#F5F5F7] cursor-pointer"
            title="Gửi hình ảnh"
            aria-label="Gửi hình ảnh"
          >
            <ImageIcon className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setIsActionDrawerOpen(true)}
            className="md:hidden w-10 h-10 mb-0.5 shrink-0 flex items-center justify-center rounded-full text-[#6E6E73] active:bg-[#F5F5F7] cursor-pointer"
            title="Menu hành động"
            aria-label="Menu hành động"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Nut gui tin nhan — mobile chi hien khi co noi dung/tep dinh
              kem (kieu Pancake: o nhap trong thi khong co nut gui). */}
          <button
            type="button"
            aria-label="Gửi tin nhắn"
            onClick={handleSend}
            className={`w-11 h-11 md:w-9 md:h-9 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shrink-0 shadow-none mb-0.5 ${inputContent.trim() || pendingAttachments.length > 0 ? "flex" : "hidden md:flex"}`}
            title="Gửi tin nhắn (Enter)"
          >
            <Send className="w-5 h-5 md:w-4 md:h-4" />
          </button>
        </div>
      </div>
      )}
    </div>
      {/* Modal Tao don (nut mo chi hien tren dien thoai; desktop dung cot
          phai "Tao don POS"). Dien san khach cua hoi thoai dang mo. */}
      <CreateOrderDedicatedModal
        isOpen={isCreateOrderOpen}
        onClose={() => setIsCreateOrderOpen(false)}
        customer={activeCustomer}
        conversationId={activeConv.id}
      />
      {/* Menu hanh dong truot tu phai kieu Pancake (man 2, chi mobile) */}
      <ChatActionDrawer
        open={isActionDrawerOpen}
        onClose={() => setIsActionDrawerOpen(false)}
        customerName={activeCustomer.name}
        customerPhone={activeCustomer.phone || ""}
        customerAddress={activeCustomer.fullAddress || activeCustomer.detailAddress || ""}
        customerTotalOrders={activeCustomer.totalOrders || 0}
        customerTotalSpent={activeCustomer.totalSpent || 0}
        customerReturnRate={activeCustomer.returnRate || 0}
        customerReturnHistory={activeCustomer.returnHistory}
        customerNotes={activeCustomer.notes}
        profileUrl={profileSearchUrl}
        orders={customerOrders}
        ordersLoading={ordersLoading}
        onViewOrder={(o) => setViewingOrder(o)}
        onSearch={() => setChatSearchOpen(true)}
        onMarkUnread={() => {
          toggleConversationReadStatus(activeConv.id, false);
          showToast("Đã đánh dấu chưa đọc");
          onBackToList?.();
        }}
        onShowAllConversations={() => {
          setSearchQuery(activeCustomer.name);
          onBackToList?.();
        }}
        onCreateOrder={handleCreateOrderFromConversation}
        onCreateOrderPOS={handleCreateOrderFromConversation}
        showToast={showToast}
      />
      {/* Chi tiet don mo tu menu hanh dong (modal full man hinh tren mobile) */}
      {viewingOrder && (
        <OrderPancakeDetailModal
          isOpen={!!viewingOrder}
          order={viewingOrder}
          onClose={() => setViewingOrder(null)}
        />
      )}
      {/* Toast nhe thay alert() */}
      {toast && (
        <div role="status" className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[70] bg-[#1D1D1F] text-white text-sm px-4 py-2.5 rounded-full shadow-lg whitespace-nowrap max-w-[92vw] truncate">
          {toast}
        </div>
      )}
    </>
  );
}
