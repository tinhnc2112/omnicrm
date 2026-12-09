import type { MessageAttachment } from "@/types";

const AUDIO_EXT_MIME: Record<string, string> = {
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
};

function extensionOf(value?: string): string {
  if (!value) return "";
  const clean = value.split(/[?#]/)[0];
  const match = clean.match(/(\.[a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : "";
}

export function inferAudioMimeType(
  name?: string,
  url?: string,
  mimeType?: string
): string | undefined {
  if (mimeType?.toLowerCase().startsWith("audio/")) return mimeType.toLowerCase();
  return AUDIO_EXT_MIME[extensionOf(name)] || AUDIO_EXT_MIME[extensionOf(url)];
}

export function isAudioAttachment(att: Partial<MessageAttachment> | null | undefined): boolean {
  if (!att) return false;
  return (
    String(att.type || "").toUpperCase() === "AUDIO" ||
    Boolean(inferAudioMimeType(att.name, att.url, att.mimeType))
  );
}

/**
 * Normalize attachments written by older sync paths. Messenger voice
 * messages used to be persisted as FILE because Graph returns
 * mime_type=audio/opus without a `type` field; inferring AUDIO here heals
 * those rows at read time without a data migration.
 */
export function normalizeMessageAttachment(raw: any): MessageAttachment | null {
  if (!raw || typeof raw !== "object") return null;
  const url = typeof raw.url === "string" ? raw.url : raw.file_url || raw.payload?.url || "";
  if (!url) return null;
  const rawType = String(raw.type || "").toUpperCase();
  const mimeType =
    typeof raw.mimeType === "string"
      ? raw.mimeType
      : typeof raw.mime_type === "string"
        ? raw.mime_type
        : undefined;
  const audioMime = inferAudioMimeType(raw.name, url, mimeType);
  let type: MessageAttachment["type"] = "FILE";
  if (rawType === "STICKER" || raw.payload?.sticker_id) type = "STICKER";
  else if (rawType === "AUDIO" || audioMime) type = "AUDIO";
  else if (rawType === "IMAGE" || mimeType?.startsWith("image/")) type = "IMAGE";
  else if (rawType === "VIDEO" || mimeType?.startsWith("video/")) type = "VIDEO";

  return {
    id: raw.id || raw.payload?.sticker_id || undefined,
    type,
    url,
    previewUrl: raw.previewUrl || raw.image_data?.preview_url || undefined,
    name: raw.name || (type === "AUDIO" ? "Tin nhắn thoại" : undefined),
    size: typeof raw.size === "number" ? raw.size : undefined,
    mimeType: type === "AUDIO" ? audioMime : mimeType,
  };
}

export function normalizeMessageAttachments(raw: unknown): MessageAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((att) => normalizeMessageAttachment(att))
    .filter((att): att is MessageAttachment => Boolean(att));
}

/** Convert one Graph API message attachment; template payloads return null. */
export function graphAttachmentToMessageAttachment(
  att: any,
  messageId: string
): MessageAttachment | null {
  if (!att || typeof att !== "object") return null;
  if (att.image_data?.url || att.mime_type?.startsWith("image/")) {
    return normalizeMessageAttachment({
      id: att.id || `att_${messageId}`,
      type: att.image_data?.render_as_sticker ? "STICKER" : "IMAGE",
      url: att.image_data?.url || att.file_url || "",
      previewUrl: att.image_data?.preview_url,
      name: att.name,
      size: att.size,
      mimeType: att.mime_type,
    });
  }
  if (att.video_data?.url || att.mime_type?.startsWith("video/")) {
    return normalizeMessageAttachment({
      id: att.id || `att_${messageId}`,
      type: "VIDEO",
      url: att.video_data?.url || att.file_url || "",
      name: att.name,
      size: att.size,
      mimeType: att.mime_type,
    });
  }
  if (att.file_url) {
    return normalizeMessageAttachment({
      id: att.id || `att_${messageId}`,
      type: att.type,
      url: att.file_url,
      name: att.name,
      size: att.size,
      mimeType: att.mime_type,
    });
  }
  return null;
}

/** Convert one Messenger webhook attachment ({ type, payload: { url } }). */
export function webhookAttachmentToMessageAttachment(
  att: any,
  fallbackId: string
): MessageAttachment | null {
  if (!att || typeof att !== "object" || att.type === "template") return null;
  const url = att.payload?.url;
  if (!url) return null;
  return normalizeMessageAttachment({
    id: att.payload?.sticker_id || fallbackId,
    type: att.payload?.sticker_id ? "STICKER" : att.type,
    url,
    name: att.payload?.name || att.name,
    size: att.payload?.size || att.size,
    mimeType: att.payload?.mime_type || att.mime_type,
  });
}

export function attachmentPlaceholder(att: Partial<MessageAttachment> | null | undefined): string {
  if (!att) return "[Tệp đính kèm]";
  if (isAudioAttachment(att)) return "[Tin nhắn thoại]";
  switch (String(att.type || "").toUpperCase()) {
    case "STICKER":
      return "[Nhãn dán]";
    case "IMAGE":
      return "[Hình ảnh]";
    case "VIDEO":
      return "[Video]";
    default:
      return "[Tệp đính kèm]";
  }
}

/**
 * Only signed Meta CDN URLs may be fetched by the authenticated audio
 * proxy. This prevents a poisoned attachment row turning the route into
 * an SSRF oracle.
 */
export function isAllowedFacebookCdnUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return (
      host === "cdn.fbsbx.com" ||
      host.endsWith(".fbsbx.com") ||
      host === "fbcdn.net" ||
      host.endsWith(".fbcdn.net")
    );
  } catch {
    return false;
  }
}
