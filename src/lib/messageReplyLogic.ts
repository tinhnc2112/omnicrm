export interface MessageReplySnapshot {
  messageId?: string;
  externalMsgId: string;
  content: string;
  senderName?: string;
}

export function extractReplyToMid(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const mid = (value as { mid?: unknown }).mid;
  return typeof mid === "string" ? mid.trim() : "";
}

export function extractReplyToText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const text = (value as { text?: unknown }).text;
  return typeof text === "string" ? text.trim() : "";
}

export function buildMetaReplyTo(externalMsgId?: string | null):
  | { reply_to: { mid: string } }
  | Record<string, never> {
  const mid = String(externalMsgId || "").trim();
  return mid ? { reply_to: { mid } } : {};
}

export function replySnapshotFromMessage(message: {
  id?: string;
  externalMsgId?: string | null;
  content?: string | null;
  senderName?: string | null;
  attachments?: Array<{ type?: string }> | null;
}): MessageReplySnapshot | null {
  const externalMsgId = String(message.externalMsgId || "").trim();
  if (!externalMsgId) return null;
  const content = String(message.content || "").trim();
  const attachmentType = message.attachments?.[0]?.type;
  const fallback =
    attachmentType === "IMAGE" || attachmentType === "image"
      ? "[Hình ảnh]"
      : attachmentType === "VIDEO"
        ? "[Video]"
        : attachmentType === "AUDIO" || attachmentType === "audio"
          ? "[Tin nhắn thoại]"
          : attachmentType
            ? "[Tệp đính kèm]"
            : "[Tin nhắn]";
  return {
    messageId: message.id,
    externalMsgId,
    content: content || fallback,
    senderName: String(message.senderName || "").trim() || undefined,
  };
}
