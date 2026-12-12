// Cửa sổ nhắn Messenger theo chính sách Meta:
// - 0-24 giờ từ tin cuối của khách: tin thường RESPONSE.
// - Trên 24 giờ đến hết 7 ngày: chỉ nhân viên tự soạn/gửi tay mới được
//   dùng MESSAGE_TAG + HUMAN_AGENT, và app phải được Meta duyệt quyền
//   human_agent + Business Verification.
// - Quá 7 ngày hoặc không xác định được tin cuối của khách: chặn gửi
//   tin tự do. Không dùng HUMAN_AGENT cho AI/bot/tự động/quảng cáo/
//   báo giá hàng loạt.
export const MESSENGER_STANDARD_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MESSENGER_HUMAN_AGENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type MessengerReplyWindowStatus =
  | "WITHIN_24H"
  | "HUMAN_AGENT_ELIGIBLE"
  | "EXPIRED_7D"
  | "UNKNOWN";

export interface MessengerReplyWindow {
  status: MessengerReplyWindowStatus;
  lastCustomerAtMs: number | null;
  standardWindowEndsAtMs: number | null;
  humanAgentWindowEndsAtMs: number | null;
  ageMs: number | null;
}

function toMs(value: Date | string | number | null | undefined): number | null {
  if (value == null) return null;
  const ms =
    value instanceof Date
      ? value.getTime()
      : typeof value === "number"
        ? value
        : new Date(value).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

export function getMessengerReplyWindow(
  lastCustomerAt: Date | string | number | null | undefined,
  now: Date | string | number = Date.now()
): MessengerReplyWindow {
  const lastCustomerAtMs = toMs(lastCustomerAt);
  const nowMs = toMs(now) ?? Date.now();
  if (lastCustomerAtMs == null) {
    return {
      status: "UNKNOWN",
      lastCustomerAtMs: null,
      standardWindowEndsAtMs: null,
      humanAgentWindowEndsAtMs: null,
      ageMs: null,
    };
  }
  const ageMs = Math.max(0, nowMs - lastCustomerAtMs);
  return {
    status:
      ageMs <= MESSENGER_STANDARD_WINDOW_MS
        ? "WITHIN_24H"
        : ageMs <= MESSENGER_HUMAN_AGENT_WINDOW_MS
          ? "HUMAN_AGENT_ELIGIBLE"
          : "EXPIRED_7D",
    lastCustomerAtMs,
    standardWindowEndsAtMs: lastCustomerAtMs + MESSENGER_STANDARD_WINDOW_MS,
    humanAgentWindowEndsAtMs: lastCustomerAtMs + MESSENGER_HUMAN_AGENT_WINDOW_MS,
    ageMs,
  };
}

export type MessengerSendDecision =
  | {
      allowed: true;
      mode: "RESPONSE" | "HUMAN_AGENT";
      window: MessengerReplyWindow;
    }
  | {
      allowed: false;
      code:
        | "LAST_CUSTOMER_MESSAGE_UNKNOWN"
        | "HUMAN_AGENT_CONFIRMATION_REQUIRED"
        | "OUTSIDE_7D_WINDOW";
      error: string;
      window: MessengerReplyWindow;
    };

export function decideMessengerSend(input: {
  lastCustomerAt: Date | string | number | null | undefined;
  now?: Date | string | number;
  requestedHumanAgent?: boolean;
  manualHumanReply?: boolean;
}): MessengerSendDecision {
  const window = getMessengerReplyWindow(input.lastCustomerAt, input.now);
  if (window.status === "UNKNOWN") {
    return {
      allowed: false,
      code: "LAST_CUSTOMER_MESSAGE_UNKNOWN",
      error:
        "Chưa xác định được tin cuối của khách nên chưa gửi. Bấm Đồng bộ để cập nhật hội thoại rồi thử lại.",
      window,
    };
  }
  if (window.status === "WITHIN_24H") {
    // Không gắn HUMAN_AGENT trong cửa sổ chuẩn; tin thường là đường đúng.
    return { allowed: true, mode: "RESPONSE", window };
  }
  if (window.status === "EXPIRED_7D") {
    return {
      allowed: false,
      code: "OUTSIDE_7D_WINDOW",
      error:
        "Tin cuối của khách đã quá 7 ngày nên không gửi tin tự do được. Cần khách nhắn lại, dùng mẫu Utility đã duyệt, hoặc quảng cáo/tin marketing đúng điều kiện.",
      window,
    };
  }
  if (!input.requestedHumanAgent || !input.manualHumanReply) {
    return {
      allowed: false,
      code: "HUMAN_AGENT_CONFIRMATION_REQUIRED",
      error:
        "Khách đã nhắn quá 24 giờ. Chỉ nhân viên tự soạn và gửi tay nội dung liên quan yêu cầu của khách mới được gửi dạng Human Agent trong vòng 7 ngày; không dùng cho AI, tự động, quảng cáo hay báo giá hàng loạt.",
      window,
    };
  }
  return { allowed: true, mode: "HUMAN_AGENT", window };
}

export function buildMessengerMessagePayload(input: {
  recipientPsid: string;
  mode: "RESPONSE" | "HUMAN_AGENT";
  message: Record<string, unknown>;
  replyToMid?: string;
}) {
  return {
    recipient: { id: input.recipientPsid },
    messaging_type: input.mode === "HUMAN_AGENT" ? "MESSAGE_TAG" : "RESPONSE",
    ...(input.mode === "HUMAN_AGENT" ? { tag: "HUMAN_AGENT" } : {}),
    ...(input.replyToMid?.trim()
      ? { reply_to: { mid: input.replyToMid.trim() } }
      : {}),
    message: input.message,
  };
}
