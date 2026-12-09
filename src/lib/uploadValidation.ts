// Pure upload validation: extension whitelist + magic bytes + canonical
// MIME type. No imports, so unit tests can load it directly.

export type UploadKind = "IMAGE" | "VIDEO" | "AUDIO" | "FILE";

export interface UploadValidation {
  ok: boolean;
  ext: string;
  contentType: string;
  kind: UploadKind;
  error?: string;
}

const EXT_INFO: Record<string, { contentType: string; kind: UploadKind }> = {
  ".jpg": { contentType: "image/jpeg", kind: "IMAGE" },
  ".jpeg": { contentType: "image/jpeg", kind: "IMAGE" },
  ".png": { contentType: "image/png", kind: "IMAGE" },
  ".webp": { contentType: "image/webp", kind: "IMAGE" },
  ".gif": { contentType: "image/gif", kind: "IMAGE" },
  ".mp4": { contentType: "video/mp4", kind: "VIDEO" },
  ".mov": { contentType: "video/quicktime", kind: "VIDEO" },
  ".webm": { contentType: "video/webm", kind: "VIDEO" },
  ".mp3": { contentType: "audio/mpeg", kind: "AUDIO" },
  ".wav": { contentType: "audio/wav", kind: "AUDIO" },
  ".m4a": { contentType: "audio/mp4", kind: "AUDIO" },
  ".ogg": { contentType: "audio/ogg", kind: "AUDIO" },
  ".pdf": { contentType: "application/pdf", kind: "FILE" },
  ".docx": {
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "FILE",
  },
  ".xlsx": {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    kind: "FILE",
  },
  ".csv": { contentType: "text/csv; charset=utf-8", kind: "FILE" },
  ".txt": { contentType: "text/plain; charset=utf-8", kind: "FILE" },
};

export function extensionOf(filename: string): string {
  const base = filename.split(/[\\/]/).pop() || "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot).toLowerCase();
}

/** Display name safe for Content-Disposition and UI: basename, no controls. */
export function safeDisplayName(filename: string): string {
  const base = (filename.split(/[\\/]/).pop() || "file")
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .trim();
  return (base || "file").slice(0, 100);
}

function ascii(buf: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = start; i < Math.min(buf.length, start + len); i++) s += String.fromCharCode(buf[i]);
  return s;
}

function startsWith(buf: Uint8Array, bytes: number[]): boolean {
  return bytes.every((b, i) => buf[i] === b);
}

function isTextBytes(buf: Uint8Array): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

function magicOk(ext: string, buf: Uint8Array): boolean {
  if (buf.length === 0) return false;
  switch (ext) {
    case ".jpg":
    case ".jpeg":
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case ".png":
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case ".gif":
      return ascii(buf, 0, 6) === "GIF87a" || ascii(buf, 0, 6) === "GIF89a";
    case ".webp":
      return ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 4) === "WEBP";
    case ".pdf":
      return ascii(buf, 0, 5) === "%PDF-";
    case ".docx":
    case ".xlsx": {
      if (!startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) return false;
      // ZIP local headers store entry names in plaintext; require the
      // OOXML marker plus the package part for the claimed type.
      const head = ascii(buf, 0, Math.min(buf.length, 65536));
      if (!head.includes("[Content_Types].xml")) return false;
      return ext === ".docx" ? head.includes("word/") : head.includes("xl/");
    }
    case ".mp4":
    case ".mov":
    case ".m4a": {
      if (ascii(buf, 4, 4) !== "ftyp") return false;
      const brand = ascii(buf, 8, 4);
      if (ext === ".mov") return brand.startsWith("qt");
      if (ext === ".m4a") return brand.startsWith("M4A") || brand.startsWith("mp4");
      return !brand.startsWith("qt");
    }
    case ".webm":
      return startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3]);
    case ".mp3":
      return (
        ascii(buf, 0, 3) === "ID3" ||
        (buf[0] === 0xff && (buf[1] === 0xfb || buf[1] === 0xf3 || buf[1] === 0xf2))
      );
    case ".wav":
      return ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 4) === "WAVE";
    case ".ogg":
      return ascii(buf, 0, 4) === "OggS";
    case ".csv":
    case ".txt":
      return isTextBytes(buf);
    default:
      return false;
  }
}

export function validateUpload(filename: string, buf: Uint8Array): UploadValidation {
  const ext = extensionOf(filename || "");
  const info = EXT_INFO[ext];
  if (!info) {
    return {
      ok: false,
      ext,
      contentType: "application/octet-stream",
      kind: "FILE",
      error: `Định dạng file "${ext || filename}" không được phép vì lý do an toàn. Chỉ chấp nhận ảnh (JPG, PNG, WEBP), video (MP4) và tài liệu (PDF, Word, Excel).`,
    };
  }
  if (!magicOk(ext, buf)) {
    return { ok: false, ext, ...info, error: "Nội dung file không khớp định dạng" };
  }
  return { ok: true, ext, ...info };
}

/** Parse a single HTTP Range header. Returns null for no/invalid range. */
export function parseRange(
  header: string | null,
  total: number
): { start: number; end: number } | "unsatisfiable" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (total <= 0) return "unsatisfiable";
  let start: number;
  let end: number;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (!suffix) return "unsatisfiable";
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? total - 1 : Math.min(Number(m[2]), total - 1);
  }
  if (start > end || start >= total) return "unsatisfiable";
  return { start, end };
}
