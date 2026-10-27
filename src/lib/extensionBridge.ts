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

let isExtensionReady = false;
const pendingRequests = new Map<
  string,
  {
    resolve: (res: ExtensionProfileResult) => void;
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

  // Gửi tín hiệu kiểm tra xem Extension có đang chạy không
  setTimeout(() => {
    try {
      window.postMessage({ type: "CHECK_EXTENSION_VERSION" }, "*");
    } catch {
      // Ignore
    }
  }, 1000);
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
