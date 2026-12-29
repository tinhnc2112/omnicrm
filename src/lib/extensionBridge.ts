/**
 * FB CRM Extension Bridge
 * Giao tiếp với Extension "FB CRM & Pancake Profile Helper"
 * để lấy UID toàn cục và mở thẳng Facebook cá nhân của khách hàng.
 */

export interface ExtensionProfileResult {
  success: boolean;
  profileUrl?: string;
  globalUid?: string;
  // URL anh that tu fbcdn do Extension lay tu hop thu dang nhap (neu co).
  // KHONG phai URL graph (Meta chi tra bong xam).
  avatarUrl?: string;
  error?: string;
}

export interface BatchThreadResult {
  threadId: string;
  globalId: string;
  avatarUrl?: string;
  // Probe 02/12: hinh dang node thread tra ve tu Extension.
  // Xoa cac field _dbg* sau khi xac dinh duoc field anh that.
  _dbgKeys?: string[];
  _dbgActorKeys?: string[];
  _dbgThreadPic?: any;
  _dbgActorPic?: any;
  // Probe 02/12 (dot 2): gia tri tho 3 field anh moi (cat ~200 ky tu o Extension).
  _dbgSquareImage?: string | null;
  _dbgImage?: string | null;
  _dbgBigImageSrc?: string | null;
}

/** Tien do quet hang loat theo tung trang (backfill avatar). */
export interface BatchProgress {
  threads: BatchThreadResult[];
  scanned: number;
  nextBefore: number | null;
}

import { isRealFbcdnAvatar } from "./facebookProfileMatch";

/**
 * Chi nhan URL anh that tu fbcdn con han. LOAI: URL graph (Meta chi tra
 * bong xam mac dinh), anh mac dinh va URL ky da het han (Meta tra 403).
 */
export function isRealFbcdnAvatarUrl(url: unknown): url is string {
  return isRealFbcdnAvatar(url);
}

/**
 * Boc URL anh ve string: Extension co the gui object {uri} (big_image_src
 * trong du lieu GraphQL la object, khong phai string). Chi boc .uri, khong
 * sinh URL moi.
 */
export function unboxAvatarUrl(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (v && typeof (v as any).uri === "string") return (v as any).uri;
  return undefined;
}

let isExtensionReady = false;
const pendingRequests = new Map<
  string,
  {
    resolve: (res: ExtensionProfileResult) => void;
    reject: (err: any) => void;
    timer: NodeJS.Timeout;
  }
>();

export interface CommentAuthorResult {
  commentId: string;
  authorId: string;
  name: string;
  avatarUrl?: string;
  profileUrl?: string;
  pageId: string;
  postId: string;
}

const pendingCommentAuthorRequests = new Map<
  string,
  {
    resolve: (res: CommentAuthorResult[]) => void;
    reject: (err: any) => void;
    timer: NodeJS.Timeout;
  }
>();

const pendingBatchRequests = new Map<
  string,
  {
    resolve: (res: BatchThreadResult[]) => void;
    reject: (err: any) => void;
    timer: NodeJS.Timeout;
    onProgress?: (p: BatchProgress) => void;
    silenceMs: number;
    rejectOnTimeout?: boolean;
    rejectOnFailure?: boolean;
    onTimeout: () => void;
  }
>();

if (typeof window !== "undefined") {
  // Lắng nghe sự kiện từ Content Script của Extension
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data) return;

    const data = event.data;

    if (data.type === "EXTENSION_LOADED" || data.type === "EXTENSION_VERSION") {
      isExtensionReady = true;
      return;
    }

    if (data.type === "CRAWL_COMMENT_AUTHORS_SUCCESS" && data.taskId) {
      const pending = pendingCommentAuthorRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingCommentAuthorRequests.delete(String(data.taskId));
        pending.resolve(Array.isArray(data.authors) ? data.authors : []);
      }
      return;
    }

    if (data.type === "CRAWL_COMMENT_AUTHORS_FAILURE" && data.taskId) {
      const pending = pendingCommentAuthorRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingCommentAuthorRequests.delete(String(data.taskId));
        pending.reject(new Error(data.error || "Extension không quét được tác giả bình luận"));
      }
      return;
    }

    if (data.type === "BATCH_GET_GLOBAL_ID_PROGRESS" && data.taskId) {
      const pending = pendingBatchRequests.get(String(data.taskId));
      if (pending) {
        // Tin nhan tien do = Extension van song: dat lai dong ho im lang.
        clearTimeout(pending.timer);
        pending.timer = setTimeout(pending.onTimeout, pending.silenceMs);
        pending.onProgress?.({
          threads: (data.threads || []).map((t: any) => ({ ...t, avatarUrl: unboxAvatarUrl(t.avatarUrl) })),
          scanned: typeof data.scanned === "number" ? data.scanned : 0,
          nextBefore: typeof data.nextBefore === "number" ? data.nextBefore : null,
        });
      }
      return;
    }

    if (data.type === "BATCH_GET_GLOBAL_ID_SUCCESS" && data.taskId) {
      const pending = pendingBatchRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingBatchRequests.delete(String(data.taskId));
        pending.resolve((data.threadsWithGlobalId || []).map((t: any) => ({ ...t, avatarUrl: unboxAvatarUrl(t.avatarUrl) })));
      }
      return;
    }

    if (data.type === "BATCH_GET_GLOBAL_ID_FAILURE" && data.taskId) {
      const pending = pendingBatchRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingBatchRequests.delete(String(data.taskId));
        if (pending.rejectOnFailure) pending.reject(new Error("Extension batch failed"));
        else pending.resolve([]);
      }
      return;
    }

    if (data.type === "GET_PROFILE_LINK_SUCCESS" && data.taskId) {
      const pending = pendingRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingRequests.delete(String(data.taskId));
        
        let globalUid: string | undefined;
        if (data.linkProfile) {
          const match = data.linkProfile.match(/facebook\.com\/(?:profile\.php\?id=)?(\d+)/);
          if (match) globalUid = match[1];
        }

        pending.resolve({
          success: true,
          profileUrl: data.linkProfile,
          globalUid,
          avatarUrl: unboxAvatarUrl(data.avatarUrl),
        });
      }
      return;
    }

    if (data.type === "GET_PROFILE_LINK_FAILURE" && data.taskId) {
      const pending = pendingRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingRequests.delete(String(data.taskId));
        pending.resolve({
          success: false,
          error: "Extension không thể lấy UID cho cuộc hội thoại này",
        });
      }
      return;
    }
  });

  // Gửi tín hiệu kiểm tra & làm ấm trước kết nối Facebook (Preload Doc IDs)
  setTimeout(() => {
    try {
      window.postMessage({ type: "CHECK_EXTENSION_VERSION" }, "*");
      window.postMessage({ type: "PRELOAD_DOC_IDS", pageId: "1268198526371807" }, "*");
      window.postMessage({ type: "PREINITIALIZE_PAGES", pages: ["1268198526371807"] }, "*");
    } catch {
      // Ignore
    }
  }, 500);
}

export function isHelperExtensionActive(): boolean {
  return isExtensionReady;
}

/**
 * Content script co the nap sau khi app da chay: ping lai vai lan thay vi
 * bo qua quet avatar chi vi lan kiem tra dau tien chua thay Extension.
 */
export async function ensureHelperExtensionActive(timeoutMs = 3000): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const startedAt = Date.now();
  while (!isExtensionReady && Date.now() - startedAt < timeoutMs) {
    try {
      window.postMessage({ type: "CHECK_EXTENSION_VERSION" }, "*");
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return isExtensionReady;
}

/**
 * Gửi yêu cầu tới Extension để lấy link Facebook cá nhân chuẩn xác
 */
export async function fetchProfileViaExtension(params: {
  pageId: string;
  threadId: string;
  customerName?: string;
  timeoutMs?: number;
}): Promise<ExtensionProfileResult> {
  if (typeof window === "undefined") {
    return { success: false, error: "SSR not supported" };
  }

  const timeoutMs = params.timeoutMs || 8000;
  const taskId = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  return new Promise<ExtensionProfileResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(taskId);
      resolve({
        success: false,
        error: "Quá thời gian phản hồi từ Extension (timeout)",
      });
    }, timeoutMs);

    pendingRequests.set(taskId, { resolve, reject, timer });

    window.postMessage(
      {
        type: "GET_PROFILE_LINK",
        pageId: String(params.pageId),
        threadId: String(params.threadId),
        customerName: params.customerName || "Khách Hàng Facebook",
        convType: "INBOX",
        taskId,
      },
      "*"
    );
  });
}

/**
 * Quét hàng loạt UID và avatar của các cuộc hội thoại trang qua Extension
 */
export async function batchGetGlobalIdsViaExtension(params: {
  pageId: string;
  maxThreadCount?: number;
  /** Thoi gian im lang toi da (ms): dat lai sau moi tin PROGRESS. Mac dinh 15000. */
  timeoutMs?: number;
  /** Goi sau moi trang quet xong (che do backfill). */
  onProgress?: (p: BatchProgress) => void;
  /** Nghi giua cac trang (ms). Chi dung cho backfill, tranh don dap. */
  pageDelayMs?: number;
  /** Cursor bat dau (ms). De null de quet tu dau; truyen nextBefore de chay tiep. */
  before?: number | null;
  /** true = reject thay vi resolve [] khi het thoi gian im lang (che do backfill). */
  rejectOnTimeout?: boolean;
  /** true = reject thay vi resolve [] khi Extension bao FAILURE (che do backfill). */
  rejectOnFailure?: boolean;
}): Promise<BatchThreadResult[]> {
  if (typeof window === "undefined") return [];

  const timeoutMs = params.timeoutMs || 15000;
  const taskId = `batch_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  return new Promise<BatchThreadResult[]>((resolve, reject) => {
    const entry: {
      resolve: (res: BatchThreadResult[]) => void;
      reject: (err: any) => void;
      timer: NodeJS.Timeout;
      onProgress?: (p: BatchProgress) => void;
      silenceMs: number;
      rejectOnTimeout?: boolean;
      rejectOnFailure?: boolean;
      onTimeout: () => void;
    } = {
      resolve,
      reject,
      timer: undefined as unknown as NodeJS.Timeout,
      onProgress: params.onProgress,
      silenceMs: timeoutMs,
      rejectOnTimeout: params.rejectOnTimeout,
      rejectOnFailure: params.rejectOnFailure,
      onTimeout: () => {
        pendingBatchRequests.delete(taskId);
        if (entry.rejectOnTimeout) entry.reject(new Error("Extension timeout"));
        else entry.resolve([]);
      },
    };
    entry.timer = setTimeout(entry.onTimeout, timeoutMs);

    pendingBatchRequests.set(taskId, entry);

    window.postMessage(
      {
        type: "BATCH_GET_GLOBAL_ID",
        pageId: String(params.pageId),
        maxThreadCount: params.maxThreadCount || 100,
        pageDelayMs: params.pageDelayMs || 0,
        before: params.before ?? null,
        taskId,
      },
      "*"
    );
  });
}

/**
 * Yeu cau Extension dung vong quet hang loat dang chay (kiem tra sau moi trang).
 */
export async function crawlCommentAuthorsViaExtension(params: {
  pageId: string;
  postId: string;
  commentIds: string[];
  timeoutMs?: number;
}): Promise<CommentAuthorResult[]> {
  if (typeof window === "undefined") return [];
  const timeoutMs = params.timeoutMs || 180000;
  const taskId = `comment_authors_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  return new Promise<CommentAuthorResult[]>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingCommentAuthorRequests.delete(taskId);
      reject(new Error("Extension quét tên/avatar bình luận quá lâu. Hãy Reload extension FB CRM & Pancake Profile Helper rồi thử lại."));
    }, timeoutMs);
    pendingCommentAuthorRequests.set(taskId, { resolve, reject, timer });
    window.postMessage(
      {
        type: "CRAWL_COMMENT_AUTHORS",
        pageId: String(params.pageId),
        postId: String(params.postId),
        commentIds: params.commentIds.map(String),
        taskId,
      },
      "*"
    );
  });
}

export function cancelBatchViaExtension(pageId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.postMessage({ type: "BATCH_CANCEL", pageId: String(pageId) }, "*");
  } catch {
    // Ignore
  }
}
