// Durable upload storage in Neon (uploaded_files). Replaces
// public/uploads, which is ephemeral/read-only on Vercel and publicly
// enumerable. Downloads require a random expiring token; only its
// SHA-256 hash is stored.
import crypto from "crypto";
import { getPrisma } from "./prisma";
import { safeDisplayName, validateUpload, type UploadKind } from "./uploadValidation";

export const UPLOAD_MAX_FILE_BYTES = 15 * 1024 * 1024;
export const UPLOAD_MAX_FILES = 10;
export const UPLOAD_MAX_TOTAL_BYTES = 30 * 1024 * 1024;
export const UPLOAD_TOKEN_TTL_MS = 7 * 24 * 3600 * 1000;

export interface StoredUpload {
  id: string;
  url: string;
  name: string;
  size: number;
  type: UploadKind;
  expiresAt: string;
}

export function hashAccessToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function storeUploadedFile(
  filename: string,
  buffer: Buffer
): Promise<StoredUpload> {
  const validation = validateUpload(filename, buffer);
  if (!validation.ok) throw new Error(validation.error || "File không hợp lệ");
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + UPLOAD_TOKEN_TTL_MS);
  const row = await getPrisma().uploadedFile.create({
    data: {
      originalName: safeDisplayName(filename),
      contentType: validation.contentType,
      sizeBytes: buffer.length,
      sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
      data: buffer,
      accessTokenHash: hashAccessToken(token),
      expiresAt,
    },
    select: { id: true },
  });
  return {
    id: row.id,
    url: `/api/upload/${row.id}?token=${token}`,
    name: safeDisplayName(filename),
    size: buffer.length,
    type: validation.kind,
    expiresAt: expiresAt.toISOString(),
  };
}
