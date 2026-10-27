/**
 * FB CRM Extension Bridge
 * Giao tiếp với Extension "FB CRM & Pancake Profile Helper"
 * để lấy UID toàn cục và mở thẳng Facebook cá nhân của khách hàng.
 */

export interface ExtensionProfileResult {
  success: boolean;
  profileUrl?: string;
  globalUid?: string;
  error?: string;
}

export interface BatchThreadResult {
  threadId: string;
  globalId: string;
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

const pendingBatchRequests = new Map<
  string,
  {
    resolve: (res: BatchThreadResult[]) => void;
    reject: (err: any) => void;
    timer: NodeJS.Timeout;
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

    if (data.type === "BATCH_GET_GLOBAL_ID_SUCCESS" && data.taskId) {
      const pending = pendingBatchRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingBatchRequests.delete(String(data.taskId));
        pending.resolve(data.threadsWithGlobalId || []);
      }
      return;
    }

    if (data.type === "BATCH_GET_GLOBAL_ID_FAILURE" && data.taskId) {
      const pending = pendingBatchRequests.get(String(data.taskId));
      if (pending) {
        clearTimeout(pending.timer);
        pendingBatchRequests.delete(String(data.taskId));
        pending.resolve([]);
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
  timeoutMs?: number;
}): Promise<BatchThreadResult[]> {
  if (typeof window === "undefined") return [];

  const timeoutMs = params.timeoutMs || 15000;
  const taskId = `batch_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  return new Promise<BatchThreadResult[]>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingBatchRequests.delete(taskId);
      resolve([]);
    }, timeoutMs);

    pendingBatchRequests.set(taskId, { resolve, reject, timer });

    window.postMessage(
      {
        type: "BATCH_GET_GLOBAL_ID",
        pageId: String(params.pageId),
        maxThreadCount: params.maxThreadCount || 100,
        taskId,
      },
      "*"
    );
  });
}
