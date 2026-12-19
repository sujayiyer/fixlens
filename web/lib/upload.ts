// Upload guardrails: jpg/png/webp only, ≤ 5 MB, EXIF stripped, resized to ≤ 1600 px.
import "server-only";
import sharp from "sharp";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 1600;
const ALLOWED = new Set(["jpeg", "png", "webp"]);

export class UploadError extends Error {}

export async function sanitizeImage(file: File): Promise<{ data: Uint8Array; mediaType: string }> {
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Photo is larger than 5 MB.");
  const input = Buffer.from(await file.arrayBuffer());
  // Trust the decoded bytes, not the file name or client-sent MIME type.
  const meta = await sharp(input).metadata().catch(() => null);
  if (!meta?.format || !ALLOWED.has(meta.format)) throw new UploadError("Please upload a JPG, PNG or WebP photo.");
  const output = await sharp(input)
    .rotate() // apply EXIF orientation before metadata is dropped
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 }) // sharp drops EXIF/GPS unless asked to keep it
    .toBuffer();
  return { data: new Uint8Array(output), mediaType: "image/webp" };
}
