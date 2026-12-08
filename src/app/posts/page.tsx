"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Newspaper,
  MessageSquare,
  ThumbsUp,
  EyeOff,
  Eye,
  Reply,
  ExternalLink,
  RefreshCw,
  Phone,
  ShoppingBag,
  X,
  Search,
  AlertTriangle,
  MoreVertical,
  Copy,
  Plus,
  Download,
  Layers,
  SlidersHorizontal,
  Image as ImageIcon,
  Video,
  FileText,
  Check,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { safeFacebookUrl } from "@/lib/facebookUrlHelper";
import { useShallow } from "zustand/react/shallow";

interface FbPost {
  id: string;
  message?: string;
  created_time?: string;
  permalink_url?: string;
  full_picture?: string;
  likes?: { summary?: { total_count?: number } };
  comments?: { summary?: { total_count?: number } };
  from?: { id?: string; name?: string; picture?: { data?: { url?: string } } };
  status_type?: string;
  attachments?: { data?: { type?: string; media_type?: string }[] };
}

interface FbComment {
  id: string;
  message?: string;
  created_time?: string;
  like_count?: number;
  comment_count?: number;
  is_hidden?: boolean;
  from?: { id?: string; name?: string; picture?: { data?: { url?: string } } };
  parent?: { id?: string };
}

interface ConnectedPage {
  pageId: string;
  pageName: string;
  pageAvatar?: string;
  isActive?: boolean;
}

interface PostState {
  topic?: string;
  ignored?: boolean;
  commentsHiddenAt?: string;
}

function fmtTime(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function extractPhone(text?: string): string {
  if (!text) return "";
  const compact = text.replace(/(?<=\d)[\s.\-](?=\d)/g, "");
  const m = compact.match(/(?:\+?84|0)(?:3|5|7|8|9)\d{8}/);
  if (!m) return "";
  let p = m[0];
  if (p.startsWith("+84")) p = "0" + p.slice(3);
  if (p.startsWith("84")) p = "0" + p.slice(2);
  return p;
}

function extractPhones(text?: string): string[] {
  if (!text) return [];
  const compact = text.replace(/(?<=\d)[\s.\-](?=\d)/g, "");
  const found = compact.match(/(?:\+?84|0)(?:3|5|7|8|9)\d{8}/g) || [];
  return [...new Set(found.map((p) => (p.startsWith("+84") ? "0" + p.slice(3) : p.startsWith("84") ? "0" + p.slice(2) : p)))];
}

// Phân loại bài đăng kiểu Pancake: Hình ảnh / Video (gồm Reel) / Bài viết (chỉ chữ).
function kindOf(p: FbPost): "image" | "video" | "text" {
  const att = p.attachments?.data?.[0];
  const isReel = (p.permalink_url || "").includes("/reel/");
  if (isReel || att?.media_type === "video" || att?.type === "video" || p.status_type === "added_video") return "video";
  if (att?.media_type === "photo" || att?.type === "photo" || att?.type === "cover_photo" || (p.status_type || "").startsWith("added_photo"))
    return "image";
  return "text";
}

function fmtCount(n?: number) {
  if (n === undefined || n === null) return "—";
  return String(n);
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function presetRange(preset: string): { from: Date | null; to: Date | null } {
  const now = new Date();
  switch (preset) {
    case "today":
      return { from: startOfDay(now), to: endOfDay(now) };
    case "yesterday": {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: startOfDay(y), to: endOfDay(y) };
    }
    case "7d": {
      const f = new Date(now);
      f.setDate(f.getDate() - 6);
      return { from: startOfDay(f), to: endOfDay(now) };
    }
    case "30d": {
      const f = new Date(now);
      f.setDate(f.getDate() - 29);
      return { from: startOfDay(f), to: endOfDay(now) };
    }
    case "thisMonth": {
      const f = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: startOfDay(f), to: endOfDay(now) };
    }
    case "lastMonth": {
      const f = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const t = new Date(now.getFullYear(), now.getMonth(), 0);
      return { from: startOfDay(f), to: endOfDay(t) };
    }
    default:
      return { from: null, to: null };
  }
}

function downloadFile(filename: string, content: string, mime = "text/csv;charset=utf-8") {
  const blob = new Blob(["﻿" + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvCell(v: unknown) {
  const s = String(v ?? "");
  return '"' + s.replace(/"/g, '""') + '"';
}

const DATE_PRESETS: { value: string; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "today", label: "Hôm nay" },
  { value: "yesterday", label: "Hôm qua" },
  { value: "7d", label: "7 ngày trước" },
  { value: "30d", label: "30 ngày trước" },
  { value: "thisMonth", label: "Tháng này" },
  { value: "lastMonth", label: "Tháng trước" },
  { value: "custom", label: "Tùy chọn ngày" },
];

const SORTS: { value: string; label: string }[] = [
  { value: "newest", label: "Mới nhất" },
  { value: "oldest", label: "Cũ nhất" },
  { value: "mostComments", label: "Nhiều bình luận" },
  { value: "leastComments", label: "Ít bình luận" },
  { value: "mostPhones", label: "Nhiều số điện thoại" },
  { value: "leastPhones", label: "Ít số điện thoại" },
];

export default function PostsPage() {
  const { products, loadAllInitialData } = useCrmStore(
    useShallow((s) => ({ products: s.products, loadAllInitialData: s.loadAllInitialData }))
  );
  const [pages, setPages] = useState<ConnectedPage[]>([]);
  const [pageId, setPageId] = useState("");
  const [pageName, setPageName] = useState("");
  const [posts, setPosts] = useState<FbPost[]>([]);
  const [postsError, setPostsError] = useState("");
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [selectedPost, setSelectedPost] = useState<FbPost | null>(null);
  const [comments, setComments] = useState<FbComment[]>([]);
  const [commentsError, setCommentsError] = useState("");
  const [loadingComments, setLoadingComments] = useState(false);
  const [postCommentText, setPostCommentText] = useState("");
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  // Panel tạo đơn nhanh từ bình luận
  const [orderComment, setOrderComment] = useState<FbComment | null>(null);
  const [orderProductQuery, setOrderProductQuery] = useState("");
  const [orderProductId, setOrderProductId] = useState("");
  const [orderVariantId, setOrderVariantId] = useState("");
  const [orderQty, setOrderQty] = useState(1);
  const [orderName, setOrderName] = useState("");
  const [orderPhone, setOrderPhone] = useState("");
  const [orderAddress, setOrderAddress] = useState("");
  const [creatingOrder, setCreatingOrder] = useState(false);
  // Bộ lọc kiểu Pancake
  const [showFilters, setShowFilters] = useState(true);
  const [query, setQuery] = useState("");
  const [datePreset, setDatePreset] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState("newest");
  const [hideFilter, setHideFilter] = useState({ hidden: false, notHidden: false, ignored: false, notIgnored: false });
  const [topicQuery, setTopicQuery] = useState("");
  const [topicFilter, setTopicFilter] = useState("");
  // Trạng thái bài viết (chủ đề, bỏ qua) — lưu local
  const [postStates, setPostStates] = useState<Record<string, PostState>>({});
  const [phoneCounts, setPhoneCounts] = useState<Record<string, number>>({});
  // Tự đếm SĐT nền khi tải xong danh sách bài viết (không cần bấm nút)
  const [countingPhones, setCountingPhones] = useState(false);
  const [countProgress, setCountProgress] = useState("");
  const countRunRef = useRef(0);
  // Menu "..." và gán chủ đề
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [topicDraft, setTopicDraft] = useState("");
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  // Gộp bài viết
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mergeMode, setMergeMode] = useState(false);
  const [mergeData, setMergeData] = useState<{ postId: string; excerpt: string; comments: FbComment[]; error: string }[]>([]);
  const [loadingMerge, setLoadingMerge] = useState(false);

  useEffect(() => {
    loadAllInitialData();
  }, [loadAllInitialData]);

  const loadPages = async () => {
    try {
      const res = await fetch("/api/facebook/config");
      const data = await res.json();
      const list: ConnectedPage[] = data.connectedPages || [];
      setPages(list);
      if (list.length > 0 && !pageId) {
        // Ưu tiên Trang mặc định của app (data.pageId), rồi tới Trang đang active.
        const def = list.find((p) => p.pageId === data.pageId) || list.find((p) => p.isActive) || list[0];
        setPageId(def.pageId);
        setPageName(def.pageName);
      }
    } catch (e) {
      setPostsError("Không tải được danh sách Fanpage đã kết nối.");
    }
  };

  const loadStates = async () => {
    try {
      const res = await fetch("/api/facebook/posts/state");
      const data = await res.json();
      if (data.success) setPostStates(data.data || {});
    } catch (e) {
      // trạng thái local không tải được thì vẫn dùng được trang, chỉ mất chủ đề/bỏ qua
    }
  };

  const loadPosts = async (pid: string) => {
    if (!pid) return;
    setLoadingPosts(true);
    setPostsError("");
    setPosts([]);
    setSelectedPost(null);
    setComments([]);
    setMergeMode(false);
    setSelectedIds(new Set());
    try {
      const res = await fetch(`/api/facebook/posts?pageId=${pid}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Không đọc được bài viết");
      setPosts(data.data || []);
      setPageName(data.pageName || "");
    } catch (e: any) {
      setPostsError(e.message || "Không đọc được bài viết từ Facebook");
    } finally {
      setLoadingPosts(false);
    }
  };

  const loadComments = async (post: FbPost) => {
    setSelectedPost(post);
    setMergeMode(false);
    setLoadingComments(true);
    setCommentsError("");
    setComments([]);
    try {
      const res = await fetch(`/api/facebook/posts/${post.id}/comments?pageId=${pageId}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Không đọc được bình luận");
      const list: FbComment[] = data.data || [];
      setComments(list);
      const phones = new Set<string>();
      list.forEach((c) => extractPhones(c.message).forEach((p) => phones.add(p)));
      setPhoneCounts((prev) => ({ ...prev, [post.id]: Math.max(prev[post.id] ?? 0, phones.size) }));
    } catch (e: any) {
      setCommentsError(e.message || "Không đọc được bình luận từ Facebook");
    } finally {
      setLoadingComments(false);
    }
  };

  useEffect(() => {
    loadPages();
    loadStates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (pageId) loadPosts(pageId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);

  const doCommentAction = async (commentId: string, action: "hide" | "unhide" | "like") => {
    if (!selectedPost) return;
    setBusyId(commentId + action);
    try {
      const res = await fetch(`/api/facebook/posts/${selectedPost.id}/comments/${commentId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, pageId }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Thao tác thất bại");
      setNotice(action === "like" ? "Đã thích bình luận." : action === "hide" ? "Đã ẩn bình luận." : "Đã hiện lại bình luận.");
      await loadComments(selectedPost);
    } catch (e: any) {
      setNotice(e.message || "Thao tác thất bại.");
    } finally {
      setBusyId(null);
    }
  };

  const sendReply = async (parentCommentId?: string) => {
    if (!selectedPost) return;
    const text = parentCommentId ? replyText : postCommentText;
    if (!text.trim()) return;
    setBusyId(parentCommentId || "post");
    try {
      const res = await fetch(`/api/facebook/posts/${selectedPost.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, parentCommentId: parentCommentId || undefined, pageId }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Không gửi được bình luận");
      setNotice("Đã gửi bình luận.");
      if (parentCommentId) {
        setReplyToId(null);
        setReplyText("");
      } else {
        setPostCommentText("");
      }
      await loadComments(selectedPost);
    } catch (e: any) {
      setNotice(e.message || "Không gửi được bình luận.");
    } finally {
      setBusyId(null);
    }
  };

  const openQuickOrder = (c: FbComment) => {
    setOrderComment(c);
    setOrderName(c.from?.name || "");
    setOrderPhone(extractPhone(c.message));
    setOrderAddress("");
    setOrderProductQuery("");
    setOrderProductId("");
    setOrderVariantId("");
    setOrderQty(1);
  };

  const filteredProducts = useMemo(() => {
    const q = orderProductQuery.trim().toLowerCase();
    const list = products || [];
    if (!q) return list.slice(0, 8);
    return list.filter((p) => (p.name || "").toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q)).slice(0, 8);
  }, [products, orderProductQuery]);

  const orderProduct = products.find((p) => p.id === orderProductId);
  const orderVariant = orderProduct?.variants?.find((v) => v.id === orderVariantId) || orderProduct?.variants?.[0];

  const submitQuickOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderProduct || !orderVariant) return;
    setCreatingOrder(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: orderName.trim() || "Khách Facebook",
          customerPhone: orderPhone.trim(),
          customerAddress: orderAddress.trim(),
          items: [
            {
              productId: orderProduct.id,
              sku: orderVariant.sku,
              name: `${orderProduct.name} - ${orderVariant.name}`,
              price: orderVariant.price,
              quantity: orderQty,
            },
          ],
          shippingFee: 0,
          discount: 0,
          paymentMethod: "COD",
          // Khong gui channelId gia khi chua chon Trang — server se dung
          // Trang Facebook chinh dang ket noi (khong tao kenh ao).
          channelId: pageId ? `fb_${pageId}` : undefined,
          pageId: pageId || "",
          pageName: pageName || "Fanpage Facebook",
          internalNote: "",
          orderSource: "facebook_comment",
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Không tạo được đơn");
      setNotice(`Đã tạo đơn #${data.data?.orderCode || ""} cho ${orderName.trim() || "khách"}.`);
      setOrderComment(null);
    } catch (err: any) {
      setNotice(err.message || "Không tạo được đơn.");
    } finally {
      setCreatingOrder(false);
    }
  };

  // ---- Trạng thái bài viết (chủ đề / bỏ qua) ----
  const saveState = async (postId: string, patch: Partial<PostState>) => {
    try {
      const res = await fetch("/api/facebook/posts/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId, ...patch }),
      });
      const data = await res.json();
      if (data.success) setPostStates((prev) => ({ ...prev, [postId]: data.data }));
      return data.success;
    } catch {
      setNotice("Không lưu được trạng thái bài viết.");
      return false;
    }
  };

  const toggleIgnore = async (post: FbPost) => {
    const cur = !!postStates[post.id]?.ignored;
    const ok = await saveState(post.id, { ignored: !cur });
    if (ok) setNotice(cur ? "Đã bỏ dấu bỏ qua bình luận." : "Đã đánh dấu bỏ qua bình luận của bài viết này.");
  };

  const saveTopic = async (postId: string) => {
    const topic = topicDraft.trim();
    const ok = await saveState(postId, { topic });
    if (ok) {
      setNotice(topic ? `Đã gán chủ đề "${topic}".` : "Đã gỡ chủ đề.");
      setEditingTopicId(null);
      setTopicDraft("");
    }
  };

  const copyPostId = async (post: FbPost) => {
    try {
      await navigator.clipboard.writeText(post.id);
      setNotice("Đã sao chép ID bài viết.");
    } catch {
      setNotice("Không sao chép được ID (trình duyệt chặn).");
    }
  };

  // ---- Thao tác hàng loạt kiểu Pancake ----
  const doBulk = async (post: FbPost, action: "hide_all" | "hide_phones" | "download_phones" | "download_comments") => {
    setMenuPostId(null);
    if (action === "hide_all") {
      if (!window.confirm(`Ẩn tất cả bình luận của bài viết này? (tối đa 200 bình luận)`)) return;
    }
    if (action === "hide_phones") {
      if (!window.confirm("Ẩn tự động các bình luận chứa số điện thoại của bài viết này?")) return;
    }
    setBulkBusy(post.id + action);
    try {
      const res = await fetch(`/api/facebook/posts/${post.id}/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, pageId }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Thao tác thất bại");
      if (action === "hide_all" || action === "hide_phones") {
        setNotice(
          `Đã ẩn ${data.hidden}/${data.targets} bình luận${data.capped ? " (chỉ xử lý 200 bình luận đầu)" : ""}${data.failed ? `, ${data.failed} bình luận ẩn lỗi` : ""}.`
        );
        await loadStates();
        if (selectedPost?.id === post.id) await loadComments(post);
      } else if (action === "download_phones") {
        const rows: string[] = [["Số điện thoại", "Người bình luận", "Thời gian", "ID bình luận"].map(csvCell).join(",")];
        (data.phones || []).forEach((r: any) => rows.push([r.phone, r.name, r.time, r.commentId].map(csvCell).join(",")));
        downloadFile(`sdt-bai-viet-${post.id}.csv`, rows.join("\n"));
        setNotice(`Đã tải xuống ${(data.phones || []).length} số điện thoại.`);
      } else if (action === "download_comments") {
        const rows: string[] = [["ID", "Người bình luận", "Thời gian", "Nội dung", "Đã ẩn", "Lượt thích"].map(csvCell).join(",")];
        (data.comments || []).forEach((r: any) =>
          rows.push([r.id, r.name, r.time, r.message, r.hidden ? "Có" : "Không", r.like_count].map(csvCell).join(","))
        );
        downloadFile(`binh-luan-bai-viet-${post.id}.csv`, rows.join("\n"));
        setNotice(`Đã tải xuống ${(data.comments || []).length} bình luận.`);
      }
    } catch (e: any) {
      setNotice(e.message || "Thao tác thất bại.");
    } finally {
      setBulkBusy(null);
    }
  };

  // ---- Xuất danh sách bài viết (CSV) — Pancake chỉ cho xuất khi đã chọn thời gian ----
  const exportPosts = () => {
    const header = ["ID bài viết", "Ngày đăng", "Người tạo", "Loại", "Chủ đề", "Nội dung", "Lượt thích", "Bình luận", "Số điện thoại", "Link"].map(csvCell).join(",");
    const rows = filteredPosts.map((p) =>
      [
        p.id,
        fmtTime(p.created_time),
        p.from?.name || pageName,
        kindOf(p) === "video" ? "Video" : kindOf(p) === "image" ? "Hình ảnh" : "Bài viết",
        postStates[p.id]?.topic || "",
        (p.message || "").replace(/\s+/g, " "),
        p.likes?.summary?.total_count ?? "",
        p.comments?.summary?.total_count ?? "",
        phoneCounts[p.id] ?? "",
        p.permalink_url || "",
      ]
        .map(csvCell)
        .join(",")
    );
    downloadFile(`bai-viet-${pageId || "fanpage"}.csv`, [header, ...rows].join("\n"));
    setNotice(`Đã xuất ${rows.length} bài viết ra file CSV.`);
  };

  // ---- Gộp bài viết ----
  const toggleSelect = (postId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const openMerge = async () => {
    const chosen = posts.filter((p) => selectedIds.has(p.id));
    if (chosen.length < 2) return;
    setMergeMode(true);
    setSelectedPost(null);
    setLoadingMerge(true);
    const results: { postId: string; excerpt: string; comments: FbComment[]; error: string }[] = [];
    for (const p of chosen) {
      try {
        const res = await fetch(`/api/facebook/posts/${p.id}/comments?pageId=${pageId}`);
        const data = await res.json();
        if (!data.success) throw new Error(data.error || "Không đọc được bình luận");
        const list: FbComment[] = data.data || [];
        results.push({ postId: p.id, excerpt: (p.message || "").slice(0, 80), comments: list, error: "" });
        const phones = new Set<string>();
        list.forEach((c) => extractPhones(c.message).forEach((x) => phones.add(x)));
        setPhoneCounts((prev) => ({ ...prev, [p.id]: Math.max(prev[p.id] ?? 0, phones.size) }));
      } catch (e: any) {
        results.push({ postId: p.id, excerpt: (p.message || "").slice(0, 80), comments: [], error: e.message || "Không đọc được bình luận" });
      }
    }
    setMergeData(results);
    setLoadingMerge(false);
  };

  // ---- Tự đếm SĐT nền cho toàn bộ bài đã tải (tuần tự, cập nhật dần vào cột SĐT) ----
  const countPhonesFor = useCallback(
    async (targets: FbPost[], runId: number) => {
      if (targets.length === 0 || !pageId) return;
      setCountingPhones(true);
      try {
        for (let i = 0; i < targets.length; i++) {
          if (countRunRef.current !== runId) return; // đã có lượt đếm mới hơn (đổi Trang / tải lại)
          const p = targets[i];
          setCountProgress(`Đang đếm SĐT... ${i + 1}/${targets.length}`);
          try {
            const res = await fetch(`/api/facebook/posts/${p.id}/bulk`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "count_phones", pageId }),
            });
            const data = await res.json();
            if (countRunRef.current !== runId) return;
            if (data.success && typeof data.phoneCount === "number") {
              const n = data.phoneCount as number;
              setPhoneCounts((prev) => ({ ...prev, [p.id]: Math.max(prev[p.id] ?? 0, n) }));
            }
          } catch {
            // Bài lỗi thì bỏ qua, đếm tiếp bài sau
          }
        }
      } finally {
        if (countRunRef.current === runId) {
          setCountingPhones(false);
          setCountProgress("");
        }
      }
    },
    [pageId]
  );

  useEffect(() => {
    if (posts.length === 0 || !pageId) return;
    const runId = ++countRunRef.current;
    countPhonesFor(posts, runId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, pageId]);

  // ---- Danh sách chủ đề đã gán ----
  const allTopics = useMemo(() => {
    const s = new Set<string>();
    Object.values(postStates).forEach((st) => {
      if (st.topic) s.add(st.topic);
    });
    return [...s].sort((a, b) => a.localeCompare(b, "vi"));
  }, [postStates]);

  // ---- Lọc + sắp xếp ----
  const filteredPosts = useMemo(() => {
    let list = [...posts];
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((p) => (p.message || "").toLowerCase().includes(q));
    const range =
      datePreset === "custom"
        ? { from: dateFrom ? startOfDay(new Date(dateFrom)) : null, to: dateTo ? endOfDay(new Date(dateTo)) : null }
        : presetRange(datePreset);
    if (range.from || range.to) {
      list = list.filter((p) => {
        const t = new Date(p.created_time || "").getTime();
        if (isNaN(t)) return false;
        if (range.from && t < range.from.getTime()) return false;
        if (range.to && t > range.to.getTime()) return false;
        return true;
      });
    }
    if (kind !== "all") list = list.filter((p) => kindOf(p) === kind);
    if (hideFilter.hidden || hideFilter.notHidden) {
      list = list.filter((p) => {
        const hidden = !!postStates[p.id]?.commentsHiddenAt;
        if (hideFilter.hidden && hideFilter.notHidden) return true;
        if (hideFilter.hidden) return hidden;
        if (hideFilter.notHidden) return !hidden;
        return true;
      });
    }
    if (hideFilter.ignored || hideFilter.notIgnored) {
      list = list.filter((p) => {
        const ignored = !!postStates[p.id]?.ignored;
        if (hideFilter.ignored && hideFilter.notIgnored) return true;
        if (hideFilter.ignored) return ignored;
        if (hideFilter.notIgnored) return !ignored;
        return true;
      });
    }
    if (topicFilter === "__none__") list = list.filter((p) => !postStates[p.id]?.topic);
    else if (topicFilter) list = list.filter((p) => postStates[p.id]?.topic === topicFilter);
    else if (topicQuery.trim()) {
      const tq = topicQuery.trim().toLowerCase();
      list = list.filter((p) => (postStates[p.id]?.topic || "").toLowerCase().includes(tq));
    }
    const cCount = (p: FbPost) => p.comments?.summary?.total_count ?? 0;
    const pCount = (p: FbPost) => phoneCounts[p.id] ?? 0;
    const tOf = (p: FbPost) => new Date(p.created_time || "").getTime() || 0;
    switch (sort) {
      case "oldest":
        list.sort((a, b) => tOf(a) - tOf(b));
        break;
      case "mostComments":
        list.sort((a, b) => cCount(b) - cCount(a));
        break;
      case "leastComments":
        list.sort((a, b) => cCount(a) - cCount(b));
        break;
      case "mostPhones":
        list.sort((a, b) => pCount(b) - pCount(a));
        break;
      case "leastPhones":
        list.sort((a, b) => pCount(a) - pCount(b));
        break;
      default:
        list.sort((a, b) => tOf(b) - tOf(a));
    }
    return list;
  }, [posts, query, datePreset, dateFrom, dateTo, kind, sort, hideFilter, topicQuery, topicFilter, postStates, phoneCounts]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#f8fafc] text-[#1D1D1F] select-none overflow-hidden">
      <div className="bg-white border-b border-[#D2D2D7] px-4 py-4 sm:px-6 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div>
            <h1 className="text-[17px] font-medium text-[#1D1D1F]">Bài viết &amp; bình luận</h1>
            <p className="text-xs text-[#6E6E73] mt-0.5">Bài viết trên Fanpage — lọc, gán chủ đề, ẩn/tải bình luận, bắt SĐT tạo đơn</p>
          </div>
          <div className="flex items-center gap-2 sm:ml-auto flex-wrap">
            <select
              value={pageId}
              onChange={(e) => setPageId(e.target.value)}
              className="h-9 px-2.5 border border-[#D2D2D7] rounded-lg bg-white text-xs text-[#424245] outline-none max-w-[260px]"
            >
              {pages.map((p) => (
                <option key={p.pageId} value={p.pageId}>
                  {p.pageName}
                </option>
              ))}
              {pages.length === 0 && <option value="">Chưa kết nối Fanpage</option>}
            </select>
            <button
              onClick={() => loadPosts(pageId)}
              disabled={loadingPosts || !pageId}
              title="Tải lại danh sách bài viết"
              className="h-9 px-3 bg-white border border-[#D2D2D7] rounded-full text-xs font-medium text-[#424245] flex items-center gap-1.5 hover:bg-[#F5F5F7] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingPosts ? "animate-spin" : ""}`} />
              Tải lại
            </button>
            <button
              onClick={exportPosts}
              disabled={datePreset === "all" || filteredPosts.length === 0}
              title={datePreset === "all" ? "Vui lòng chọn thời gian" : "Xuất danh sách bài viết ra CSV"}
              className="h-9 px-3 bg-white border border-[#D2D2D7] rounded-full text-xs font-medium text-[#424245] flex items-center gap-1.5 hover:bg-[#F5F5F7] disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất CSV
            </button>
            {selectedIds.size >= 2 && !mergeMode && (
              <button
                onClick={openMerge}
                className="h-9 px-3 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-xs font-medium flex items-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5" />
                Gộp bài viết ({selectedIds.size})
              </button>
            )}
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`h-9 px-3 border rounded-full text-xs font-medium flex items-center gap-1.5 ${
                showFilters ? "bg-blue-50 border-blue-200 text-[#1D4ED8]" : "bg-white border-[#D2D2D7] text-[#424245] hover:bg-[#F5F5F7]"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Bộ lọc
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div className="bg-blue-50 border-b border-blue-100 px-4 py-2 text-xs text-[#1D4ED8] flex items-center justify-between shrink-0">
          <span>{notice}</span>
          <button onClick={() => setNotice("")} className="text-[#6E6E73] hover:text-[#1D1D1F]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Cột lọc kiểu Pancake */}
        {showFilters && (
          <div className="w-[236px] shrink-0 border-r border-[#D2D2D7] bg-white overflow-y-auto p-3 space-y-5">
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">Tìm kiếm bài viết</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Nhập nội dung cần tìm..."
                  className="w-full pl-8 pr-3 h-9 border border-[#D2D2D7] rounded-lg text-[13px] outline-none focus:border-[#0071E3]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">Thời gian đăng</label>
              <div className="flex flex-wrap gap-1.5">
                {DATE_PRESETS.map((d) => (
                  <button
                    key={d.value}
                    onClick={() => setDatePreset(d.value)}
                    className={`h-7 px-2.5 rounded-full text-[11px] font-medium border ${
                      datePreset === d.value
                        ? "bg-[#0071E3] border-[#0071E3] text-white"
                        : "bg-white border-[#D2D2D7] text-[#424245] hover:bg-[#F5F5F7]"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              {datePreset === "custom" && (
                <div className="flex items-center gap-1.5 mt-2">
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="flex-1 min-w-0 h-8 px-1.5 border border-[#D2D2D7] rounded-lg text-[11px] outline-none"
                  />
                  <span className="text-[11px] text-[#86868B]">→</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="flex-1 min-w-0 h-8 px-1.5 border border-[#D2D2D7] rounded-lg text-[11px] outline-none"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">Loại bài đăng</label>
              <div className="space-y-1">
                {[
                  { value: "all", label: "Tất cả bài đăng" },
                  { value: "image", label: "Hình ảnh" },
                  { value: "video", label: "Video" },
                  { value: "text", label: "Bài viết" },
                ].map((o) => (
                  <button
                    key={o.value}
                    onClick={() => setKind(o.value)}
                    className={`w-full h-8 px-2.5 rounded-lg text-[13px] text-left flex items-center gap-2 ${
                      kind === o.value ? "bg-blue-50 text-[#1D4ED8] font-medium" : "text-[#424245] hover:bg-[#F5F5F7]"
                    }`}
                  >
                    {kind === o.value ? <Check className="w-3.5 h-3.5 shrink-0" /> : <span className="w-3.5 shrink-0" />}
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">Sắp xếp theo</label>
              <div className="space-y-1">
                {SORTS.map((o) => (
                  <button
                    key={o.value}
                    onClick={() => setSort(o.value)}
                    className={`w-full h-8 px-2.5 rounded-lg text-[13px] text-left flex items-center gap-2 ${
                      sort === o.value ? "bg-blue-50 text-[#1D4ED8] font-medium" : "text-[#424245] hover:bg-[#F5F5F7]"
                    }`}
                  >
                    {sort === o.value ? <Check className="w-3.5 h-3.5 shrink-0" /> : <span className="w-3.5 shrink-0" />}
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">Lọc bình luận</label>
              <div className="space-y-1.5">
                {[
                  { key: "hidden", label: "Ẩn bình luận" },
                  { key: "notHidden", label: "Không ẩn bình luận" },
                  { key: "ignored", label: "Bỏ qua bình luận" },
                  { key: "notIgnored", label: "Không bỏ qua bình luận" },
                ].map((o) => (
                  <label key={o.key} className="flex items-center gap-2 text-[13px] text-[#424245] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideFilter[o.key as keyof typeof hideFilter]}
                      onChange={(e) => setHideFilter((prev) => ({ ...prev, [o.key]: e.target.checked }))}
                      className="w-4 h-4 accent-[#0071E3]"
                    />
                    {o.label}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">Chủ đề</label>
              <div className="relative mb-1.5">
                <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={topicQuery}
                  onChange={(e) => {
                    setTopicQuery(e.target.value);
                    if (topicFilter) setTopicFilter("");
                  }}
                  placeholder="Tìm kiếm chủ đề..."
                  className="w-full pl-8 pr-3 h-9 border border-[#D2D2D7] rounded-lg text-[13px] outline-none focus:border-[#0071E3]"
                />
              </div>
              <div className="space-y-1">
                <button
                  onClick={() => {
                    setTopicFilter(topicFilter === "__none__" ? "" : "__none__");
                    setTopicQuery("");
                  }}
                  className={`w-full h-8 px-2.5 rounded-lg text-[13px] text-left flex items-center gap-2 ${
                    topicFilter === "__none__" ? "bg-blue-50 text-[#1D4ED8] font-medium" : "text-[#424245] hover:bg-[#F5F5F7]"
                  }`}
                >
                  Không có chủ đề
                </button>
                {allTopics
                  .filter((t) => !topicQuery.trim() || t.toLowerCase().includes(topicQuery.trim().toLowerCase()))
                  .map((t) => (
                    <button
                      key={t}
                      onClick={() => setTopicFilter(topicFilter === t ? "" : t)}
                      className={`w-full h-8 px-2.5 rounded-lg text-[13px] text-left flex items-center gap-2 ${
                        topicFilter === t ? "bg-blue-50 text-[#1D4ED8] font-medium" : "text-[#424245] hover:bg-[#F5F5F7]"
                      }`}
                    >
                      <span className="truncate">{t}</span>
                    </button>
                  ))}
              </div>
            </div>
            {(query || datePreset !== "all" || kind !== "all" || sort !== "newest" || topicFilter || topicQuery || Object.values(hideFilter).some(Boolean)) && (
              <button
                onClick={() => {
                  setQuery("");
                  setDatePreset("all");
                  setDateFrom("");
                  setDateTo("");
                  setKind("all");
                  setSort("newest");
                  setHideFilter({ hidden: false, notHidden: false, ignored: false, notIgnored: false });
                  setTopicQuery("");
                  setTopicFilter("");
                }}
                className="w-full h-8 text-[12px] font-medium text-[#DC2626] hover:bg-red-50 rounded-lg"
              >
                Xóa tất cả bộ lọc
              </button>
            )}
          </div>
        )}

        {/* Bảng bài viết kiểu Pancake */}
        <div className="flex-1 min-w-0 overflow-y-auto bg-white">
          {loadingPosts && <p className="p-4 text-xs text-[#6E6E73]">Đang tải bài viết từ Facebook...</p>}
          {postsError && (
            <div className="m-3 bg-amber-50 border border-amber-200 rounded-[14px] p-3 text-xs text-amber-800 space-y-1.5">
              <div className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Không đọc được bài viết
              </div>
              <p className="break-words">{postsError}</p>
              <p>
                Token hiện tại có thể thiếu quyền đọc bài viết/bình luận (pages_read_engagement, pages_read_user_content).
                Kiểm tra quyền trong app Meta rồi kết nối lại Fanpage.
              </p>
              <button onClick={() => loadPosts(pageId)} className="h-8 px-3 bg-white border border-amber-300 rounded-full font-medium text-amber-900">
                Thử lại
              </button>
            </div>
          )}
          {!loadingPosts && !postsError && posts.length === 0 && (
            <div className="py-16 text-center px-4">
              <Newspaper className="w-8 h-8 text-[#D2D2D7] mx-auto mb-2" />
              <p className="text-sm text-[#6E6E73]">Chưa có bài viết nào trên Fanpage này.</p>
            </div>
          )}
          {!loadingPosts && !postsError && posts.length > 0 && (
            <>
              <div className="px-3 pt-3 pb-1 flex items-center justify-between gap-2">
                <p className="text-xs text-[#6E6E73]">
                  {filteredPosts.length} / {posts.length} bài viết
                  {selectedIds.size > 0 && <span> · đã chọn {selectedIds.size} bài</span>}
                  {countingPhones && <span> · {countProgress || "Đang đếm SĐT..."}</span>}
                </p>
              </div>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-left text-[11px] text-[#6E6E73] border-b border-[#E8E8ED] sticky top-0 bg-white z-10">
                    <th className="w-9 px-2 py-2">
                      <input
                        type="checkbox"
                        checked={filteredPosts.length > 0 && filteredPosts.every((p) => selectedIds.has(p.id))}
                        onChange={(e) => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) filteredPosts.forEach((p) => next.add(p.id));
                            else filteredPosts.forEach((p) => next.delete(p.id));
                            return next;
                          });
                        }}
                        className="w-4 h-4 accent-[#0071E3]"
                        title="Chọn tất cả"
                      />
                    </th>
                    <th className="px-2 py-2 font-medium">Nội dung bài viết</th>
                    <th className="w-[150px] px-2 py-2 font-medium">Chủ đề</th>
                    <th className="w-[150px] px-2 py-2 font-medium">Người tạo</th>
                    <th className="w-[104px] px-2 py-2 font-medium text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPosts.map((p) => {
                    const k = kindOf(p);
                    const st = postStates[p.id];
                    const isReel = (p.permalink_url || "").includes("/reel/");
                    const isSelected = selectedPost?.id === p.id;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => loadComments(p)}
                        className={`border-b border-[#E8E8ED] cursor-pointer align-top ${
                          isSelected ? "bg-blue-50/60" : "hover:bg-[#F5F5F7]/70"
                        }`}
                      >
                        <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(p.id)}
                            onChange={() => toggleSelect(p.id)}
                            className="w-4 h-4 accent-[#0071E3] mt-1"
                            title="Chọn để gộp bài viết"
                          />
                        </td>
                        <td className="px-2 py-3">
                          <div className="flex gap-2.5">
                            <div className="relative shrink-0">
                              {p.full_picture ? (
                                <img src={p.full_picture} alt="" className="w-14 h-14 rounded-lg object-cover bg-[#F5F5F7]" />
                              ) : (
                                <div className="w-14 h-14 rounded-lg bg-[#F5F5F7] flex items-center justify-center">
                                  <FileText className="w-5 h-5 text-[#D2D2D7]" />
                                </div>
                              )}
                              <span
                                className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center border-2 border-white ${
                                  k === "video" ? "bg-[#EB2F96]" : k === "image" ? "bg-[#0071E3]" : "bg-[#6E6E73]"
                                }`}
                                title={k === "video" ? "Video / Reel" : k === "image" ? "Hình ảnh" : "Bài viết"}
                              >
                                {k === "video" ? (
                                  <Video className="w-3 h-3 text-white" />
                                ) : k === "image" ? (
                                  <ImageIcon className="w-3 h-3 text-white" />
                                ) : (
                                  <FileText className="w-3 h-3 text-white" />
                                )}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[13px] text-[#1D1D1F] leading-snug line-clamp-2" title={p.message || ""}>
                                {p.message || "(Bài viết không có nội dung chữ)"}
                                {isReel && <span className="ml-1.5 text-[10px] font-medium text-[#EB2F96]">Reel</span>}
                              </p>
                              <p className="text-[11px] text-[#86868B] mt-1">{fmtTime(p.created_time)}</p>
                              <p className="text-[11px] text-[#6E6E73] mt-0.5 flex items-center gap-2.5">
                                <span className="flex items-center gap-0.5" title="Số lượt thích">
                                  <ThumbsUp className="w-3 h-3" /> {fmtCount(p.likes?.summary?.total_count)}
                                </span>
                                <span className="flex items-center gap-0.5" title="Số lượt bình luận">
                                  <MessageSquare className="w-3 h-3" /> {fmtCount(p.comments?.summary?.total_count)}
                                </span>
                                <span className="flex items-center gap-0.5" title="Số điện thoại trong bình luận (tự đếm khi tải danh sách)">
                                  <Phone className="w-3 h-3" /> {phoneCounts[p.id] ?? "—"}
                                </span>
                                {st?.ignored && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200">
                                    Đã bỏ qua
                                  </span>
                                )}
                                {st?.commentsHiddenAt && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 border border-amber-200">
                                    Đã ẩn BL
                                  </span>
                                )}
                                {safeFacebookUrl(p.permalink_url) && (
                                  <a
                                    href={safeFacebookUrl(p.permalink_url) || undefined}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-[#0071E3] hover:underline flex items-center gap-0.5"
                                  >
                                    Mở bài <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
                          {editingTopicId === p.id ? (
                            <div className="flex gap-1">
                              <input
                                autoFocus
                                type="text"
                                value={topicDraft}
                                onChange={(e) => setTopicDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveTopic(p.id);
                                  if (e.key === "Escape") setEditingTopicId(null);
                                }}
                                placeholder="Nhập chủ đề..."
                                list="post-topics"
                                className="w-[110px] h-8 px-2 border border-[#0071E3] rounded-lg text-[12px] outline-none"
                              />
                              <datalist id="post-topics">
                                {allTopics.map((t) => (
                                  <option key={t} value={t} />
                                ))}
                              </datalist>
                              <button onClick={() => saveTopic(p.id)} className="w-8 h-8 rounded-lg bg-[#0071E3] text-white flex items-center justify-center" title="Lưu chủ đề">
                                <Check className="w-4 h-4" />
                              </button>
                            </div>
                          ) : st?.topic ? (
                            <button
                              onClick={() => setTopicFilter(topicFilter === st.topic ? "" : (st.topic as string))}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-medium text-[#1D4ED8] max-w-[140px]"
                              title="Bấm để lọc theo chủ đề này"
                            >
                              <span className="truncate">{st.topic}</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                setEditingTopicId(p.id);
                                setTopicDraft("");
                              }}
                              className="w-7 h-7 rounded-full border border-[#D2D2D7] text-[#6E6E73] hover:bg-[#F5F5F7] flex items-center justify-center"
                              title="Gán chủ đề"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {st?.topic && editingTopicId !== p.id && (
                            <button
                              onClick={() => {
                                setEditingTopicId(p.id);
                                setTopicDraft(st.topic || "");
                              }}
                              className="ml-1 text-[11px] text-[#0071E3] hover:underline"
                            >
                              Sửa
                            </button>
                          )}
                        </td>
                        <td className="px-2 py-3">
                          <div className="flex items-center gap-2 min-w-0">
                            {p.from?.picture?.data?.url ? (
                              <img src={p.from.picture.data.url} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" />
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-[#D2D2D7] text-white flex items-center justify-center text-[11px] font-medium shrink-0">
                                {(p.from?.name || pageName || "?").charAt(0)}
                              </div>
                            )}
                            <span className="text-[12px] text-[#424245] truncate">{p.from?.name || pageName || "—"}</span>
                          </div>
                        </td>
                        <td className="px-2 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1 relative">
                            <button
                              onClick={() => copyPostId(p)}
                              className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] text-[#515154] flex items-center justify-center"
                              title="Sao chép ID"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setMenuPostId(menuPostId === p.id ? null : p.id)}
                              className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] text-[#515154] flex items-center justify-center"
                              title="Thao tác"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                            {menuPostId === p.id && (
                              <>
                                <div className="fixed inset-0 z-10" onClick={() => setMenuPostId(null)} />
                                <div className="absolute right-0 top-9 z-20 w-72 bg-white border border-[#D2D2D7] rounded-[14px] shadow-lg py-1 text-left overflow-hidden">
                                  <button
                                    onClick={() => {
                                      setMenuPostId(null);
                                      toggleIgnore(p);
                                    }}
                                    className="w-full px-3 py-2 text-[13px] text-[#1D1D1F] hover:bg-[#F5F5F7] flex items-center gap-2"
                                  >
                                    <EyeOff className="w-4 h-4 text-[#6E6E73]" />
                                    {st?.ignored ? "Bỏ dấu bỏ qua bình luận" : "Bỏ qua bình luận"}
                                  </button>
                                  <button
                                    onClick={() => doBulk(p, "hide_all")}
                                    disabled={bulkBusy === p.id + "hide_all"}
                                    className="w-full px-3 py-2 text-[13px] text-[#1D1D1F] hover:bg-[#F5F5F7] flex items-center gap-2 disabled:opacity-50"
                                  >
                                    <EyeOff className="w-4 h-4 text-[#6E6E73]" />
                                    Ẩn tất cả bình luận
                                  </button>
                                  <button
                                    onClick={() => doBulk(p, "hide_phones")}
                                    disabled={bulkBusy === p.id + "hide_phones"}
                                    className="w-full px-3 py-2 text-[13px] text-[#1D1D1F] hover:bg-[#F5F5F7] flex items-center gap-2 disabled:opacity-50"
                                  >
                                    <Phone className="w-4 h-4 text-[#6E6E73]" />
                                    Ẩn bình luận có số điện thoại
                                  </button>
                                  <div className="h-px bg-[#E8E8ED] my-1" />
                                  <button
                                    onClick={() => doBulk(p, "download_phones")}
                                    disabled={bulkBusy === p.id + "download_phones"}
                                    className="w-full px-3 py-2 text-[13px] text-[#1D1D1F] hover:bg-[#F5F5F7] flex items-center gap-2 disabled:opacity-50"
                                  >
                                    <Download className="w-4 h-4 text-[#6E6E73]" />
                                    Tải xuống số điện thoại
                                  </button>
                                  <button
                                    onClick={() => doBulk(p, "download_comments")}
                                    disabled={bulkBusy === p.id + "download_comments"}
                                    className="w-full px-3 py-2 text-[13px] text-[#1D1D1F] hover:bg-[#F5F5F7] flex items-center gap-2 disabled:opacity-50"
                                  >
                                    <Download className="w-4 h-4 text-[#6E6E73]" />
                                    Tải xuống bình luận
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredPosts.length === 0 && (
                <p className="text-xs text-[#86868B] text-center py-10">Không có bài viết nào khớp bộ lọc hiện tại.</p>
              )}
            </>
          )}
        </div>

        {/* Cột bình luận / gộp bài viết */}
        {(selectedPost || mergeMode) && (
          <div className="w-[420px] max-w-[45%] shrink-0 border-l border-[#D2D2D7] bg-white flex flex-col min-w-0">
            {mergeMode ? (
              <>
                <div className="p-4 border-b border-[#E8E8ED] shrink-0 flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[14px] font-medium text-[#1D1D1F]">Gộp {mergeData.length} bài viết</p>
                    <p className="text-[11px] text-[#86868B] mt-0.5">Bình luận của các bài viết đã chọn, gộp chung một chỗ.</p>
                  </div>
                  <button
                    onClick={() => {
                      setMergeMode(false);
                      setMergeData([]);
                    }}
                    className="w-8 h-8 flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] rounded-full hover:bg-[#F5F5F7] shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {loadingMerge && <p className="text-xs text-[#6E6E73]">Đang tải bình luận của các bài viết...</p>}
                  {!loadingMerge &&
                    mergeData.map((m) => (
                      <div key={m.postId} className="border border-[#E8E8ED] rounded-[14px] p-3">
                        <p className="text-[12px] font-medium text-[#1D1D1F] line-clamp-2">{m.excerpt || "(Bài viết không có nội dung chữ)"}</p>
                        <p className="text-[11px] text-[#86868B] mt-0.5">
                          {m.error ? m.error : `${m.comments.length} bình luận`}
                        </p>
                        <div className="mt-2 space-y-2">
                          {m.comments.map((c) => (
                            <div key={c.id} className="bg-[#F5F5F7] rounded-[12px] p-2.5">
                              <div className="flex items-center gap-2">
                                <span className="text-[12px] font-medium text-[#1D1D1F]">{c.from?.name || "Người dùng Facebook"}</span>
                                <span className="text-[10px] text-[#86868B]">{fmtTime(c.created_time)}</span>
                                {c.is_hidden && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700">Đã ẩn</span>
                                )}
                              </div>
                              <p className="text-[12px] text-[#424245] mt-0.5 whitespace-pre-wrap break-words">{c.message || ""}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              </>
            ) : selectedPost ? (
              <>
                <div className="p-4 border-b border-[#E8E8ED] shrink-0">
                  <p className="text-[13px] text-[#1D1D1F] leading-snug line-clamp-3">{selectedPost.message || "(Bài viết không có nội dung chữ)"}</p>
                  <p className="text-[11px] text-[#86868B] mt-1">
                    {fmtTime(selectedPost.created_time)} · {fmtCount(selectedPost.likes?.summary?.total_count)} lượt thích ·{" "}
                    {fmtCount(selectedPost.comments?.summary?.total_count)} bình luận
                    {phoneCounts[selectedPost.id] !== undefined && ` · ${phoneCounts[selectedPost.id]} số điện thoại`}
                  </p>
                  <div className="flex gap-2 mt-3">
                    <input
                      type="text"
                      value={postCommentText}
                      onChange={(e) => setPostCommentText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") sendReply();
                      }}
                      placeholder="Bình luận lên bài viết với tư cách Fanpage..."
                      className="flex-1 h-9 px-3 border border-[#D2D2D7] rounded-lg text-sm outline-none focus:border-[#0071E3]"
                    />
                    <button
                      onClick={() => sendReply()}
                      disabled={!postCommentText.trim() || busyId === "post"}
                      className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[13px] font-medium disabled:opacity-50"
                    >
                      Gửi
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {loadingComments && <p className="text-xs text-[#6E6E73]">Đang tải bình luận...</p>}
                  {commentsError && (
                    <div className="bg-amber-50 border border-amber-200 rounded-[14px] p-3 text-xs text-amber-800 space-y-1.5">
                      <div className="flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        Không đọc được bình luận
                      </div>
                      <p className="break-words">{commentsError}</p>
                      <p>
                        Token hiện tại có thể thiếu quyền đọc bình luận (pages_read_user_content). Kiểm tra quyền trong app
                        Meta rồi kết nối lại Fanpage. Không có dữ liệu bình luận nào được tạo sẵn.
                      </p>
                      <button
                        onClick={() => loadComments(selectedPost)}
                        className="h-8 px-3 bg-white border border-amber-300 rounded-full font-medium text-amber-900"
                      >
                        Thử lại
                      </button>
                    </div>
                  )}
                  {!loadingComments && !commentsError && comments.length === 0 && (
                    <p className="text-xs text-[#86868B] text-center py-8">Bài viết này chưa có bình luận nào.</p>
                  )}
                  {comments.map((c) => {
                    const phone = extractPhone(c.message);
                    const avatarUrl = c.from?.picture?.data?.url;
                    return (
                      <div key={c.id} className="bg-[#F5F5F7] rounded-[14px] p-3">
                        <div className="flex items-start gap-2.5">
                          {avatarUrl ? (
                            <img src={avatarUrl} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-[#D2D2D7] text-white flex items-center justify-center text-xs font-medium shrink-0">
                              {(c.from?.name || "?").charAt(0)}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13px] font-medium text-[#1D1D1F]">{c.from?.name || "Người dùng Facebook"}</span>
                              <span className="text-[11px] text-[#86868B]">{fmtTime(c.created_time)}</span>
                              {c.is_hidden && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 border border-amber-200">
                                  Đã ẩn
                                </span>
                              )}
                              {(c.like_count ?? 0) > 0 && (
                                <span className="text-[11px] text-[#6E6E73] flex items-center gap-0.5">
                                  <ThumbsUp className="w-3 h-3" /> {c.like_count}
                                </span>
                              )}
                              {(c.comment_count ?? 0) > 0 && (
                                <span className="text-[11px] text-[#6E6E73]">{c.comment_count} trả lời</span>
                              )}
                            </div>
                            <p className="text-[13px] text-[#424245] mt-0.5 whitespace-pre-wrap break-words">{c.message || ""}</p>
                            {phone && (
                              <div className="mt-2 flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-medium text-[#1D4ED8]">
                                  <Phone className="w-3 h-3" /> {phone}
                                </span>
                                <button
                                  onClick={() => openQuickOrder(c)}
                                  className="h-7 px-3 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[11px] font-medium flex items-center gap-1"
                                >
                                  <ShoppingBag className="w-3 h-3" /> Tạo đơn
                                </button>
                              </div>
                            )}
                            <div className="mt-2 flex items-center gap-1">
                              <button
                                onClick={() => {
                                  setReplyToId(replyToId === c.id ? null : c.id);
                                  setReplyText("");
                                }}
                                className="h-7 px-2.5 text-[11px] font-medium text-[#515154] hover:bg-white rounded-full flex items-center gap-1"
                              >
                                <Reply className="w-3 h-3" /> Trả lời
                              </button>
                              <button
                                onClick={() => doCommentAction(c.id, c.is_hidden ? "unhide" : "hide")}
                                disabled={busyId === c.id + (c.is_hidden ? "unhide" : "hide")}
                                className="h-7 px-2.5 text-[11px] font-medium text-[#515154] hover:bg-white rounded-full flex items-center gap-1 disabled:opacity-50"
                              >
                                {c.is_hidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                                {c.is_hidden ? "Hiện lại" : "Ẩn"}
                              </button>
                              <button
                                onClick={() => doCommentAction(c.id, "like")}
                                disabled={busyId === c.id + "like"}
                                className="h-7 px-2.5 text-[11px] font-medium text-[#515154] hover:bg-white rounded-full flex items-center gap-1 disabled:opacity-50"
                              >
                                <ThumbsUp className="w-3 h-3" /> Thích
                              </button>
                            </div>
                            {replyToId === c.id && (
                              <div className="flex gap-2 mt-2">
                                <input
                                  type="text"
                                  autoFocus
                                  value={replyText}
                                  onChange={(e) => setReplyText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") sendReply(c.id);
                                  }}
                                  placeholder={`Trả lời ${c.from?.name || "bình luận"}...`}
                                  className="flex-1 h-9 px-3 border border-[#D2D2D7] rounded-lg text-sm bg-white outline-none focus:border-[#0071E3]"
                                />
                                <button
                                  onClick={() => sendReply(c.id)}
                                  disabled={!replyText.trim() || busyId === c.id}
                                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[13px] font-medium disabled:opacity-50"
                                >
                                  Gửi
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        )}
      </div>

      {/* Modal tạo đơn nhanh từ bình luận */}
      {orderComment && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#D2D2D7] w-full max-w-md max-h-[85vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
              <h3 className="font-medium text-sm text-[#1D1D1F]">Tạo đơn từ bình luận</h3>
              <button
                onClick={() => setOrderComment(null)}
                className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#515154] rounded-full hover:bg-[#F5F5F7]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitQuickOrder} className="p-5 space-y-3.5 text-sm">
              <div className="bg-[#F5F5F7] rounded-[14px] p-3 text-xs text-[#515154]">
                <span className="font-medium text-[#1D1D1F]">{orderComment.from?.name || "Khách"}</span>:{" "}
                {orderComment.message || ""}
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Tên khách hàng *</label>
                <input required type="text" value={orderName} onChange={(e) => setOrderName(e.target.value)} className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Số điện thoại *</label>
                <input required type="text" value={orderPhone} onChange={(e) => setOrderPhone(e.target.value)} className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Địa chỉ giao hàng</label>
                <textarea rows={2} value={orderAddress} onChange={(e) => setOrderAddress(e.target.value)} className="w-full p-2.5 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] resize-none" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">Sản phẩm</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderProductQuery}
                    onChange={(e) => {
                      setOrderProductQuery(e.target.value);
                      setOrderProductId("");
                      setOrderVariantId("");
                    }}
                    placeholder="Tìm sản phẩm..."
                    className="w-full pl-8 pr-3 h-10 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] text-sm"
                  />
                </div>
                <div className="mt-1.5 space-y-1 max-h-36 overflow-y-auto">
                  {filteredProducts.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => {
                        setOrderProductId(p.id);
                        setOrderVariantId(p.variants?.[0]?.id || "");
                        setOrderProductQuery(p.name);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-[13px] ${
                        orderProductId === p.id ? "bg-blue-50 text-[#1D4ED8] font-medium" : "hover:bg-[#F5F5F7]"
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                  {filteredProducts.length === 0 && <p className="text-xs text-[#86868B] px-1 py-1">Không tìm thấy sản phẩm.</p>}
                </div>
              </div>
              {orderProduct && orderProduct.variants && orderProduct.variants.length > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#6E6E73] mb-1">Mẫu mã</label>
                    <select
                      value={orderVariantId}
                      onChange={(e) => setOrderVariantId(e.target.value)}
                      className="w-full h-10 px-2 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] bg-white text-sm"
                    >
                      {orderProduct.variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} — {(v.price || 0).toLocaleString("vi-VN")}đ
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6E6E73] mb-1">Số lượng</label>
                    <input
                      type="number"
                      min={1}
                      value={orderQty}
                      onChange={(e) => setOrderQty(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full h-10 px-3 border border-zinc-300 rounded-lg outline-none focus:border-[#0071E3] tabular-nums"
                    />
                  </div>
                </div>
              )}
              {orderVariant && (
                <p className="text-xs text-[#6E6E73]">
                  Tổng tiền hàng:{" "}
                  <span className="font-medium text-[#1D1D1F] tabular-nums">
                    {((orderVariant.price || 0) * orderQty).toLocaleString("vi-VN")}đ
                  </span>{" "}
                  (COD, chưa tính phí ship)
                </p>
              )}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button type="button" onClick={() => setOrderComment(null)} className="h-9 px-4 text-sm font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-full">
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!orderProduct || !orderVariant || creatingOrder}
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium rounded-full disabled:opacity-50"
                >
                  {creatingOrder ? "Đang tạo..." : "Tạo đơn"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
