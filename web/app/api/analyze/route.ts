// POST multipart {image?, text?, example?} → NDJSON stream of StreamEvents.
import { isValidToken } from "@/lib/admin";
import { runAgent } from "@/lib/agent/run";
import { checkRateLimit } from "@/lib/ratelimit";
import type { StreamEvent } from "@/lib/types";
import { MAX_UPLOAD_BYTES, sanitizeImage, UploadError } from "@/lib/upload";

export const maxDuration = 60;

const MAX_TEXT = 500;

function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
}

function errorResponse(message: string, status: number, retryAfter?: number) {
  const body: StreamEvent = { type: "error", message, retryAfter };
  return new Response(JSON.stringify(body) + "\n", {
    status,
    headers: { "content-type": "application/x-ndjson", ...(retryAfter ? { "retry-after": String(retryAfter) } : {}) },
  });
}

export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024) {
    return errorResponse("Photo is larger than 5 MB.", 413);
  }
  // Eval runs authenticate with ADMIN_TOKEN and skip the per-IP limit.
  const isEval = isValidToken(req.headers.get("x-admin-token") ?? "");
  const limit = isEval ? { ok: true, retryAfter: 0 } : await checkRateLimit(clientIp(req));
  if (!limit.ok) {
    return errorResponse("You've reached 10 analyses per hour. Please try again later.", 429, limit.retryAfter);
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return errorResponse("Expected a multipart form.", 400);
  }
  const file = form.get("image");
  const text = String(form.get("text") ?? "").slice(0, MAX_TEXT);
  const exampleId = String(form.get("example") ?? "") || undefined;

  let image: Awaited<ReturnType<typeof sanitizeImage>> | undefined;
  if (file instanceof File && file.size > 0) {
    try {
      image = await sanitizeImage(file);
    } catch (err) {
      if (err instanceof UploadError) return errorResponse(err.message, 400);
      throw err;
    }
  }
  if (!image && !text.trim() && !exampleId) return errorResponse("Add a photo or describe the problem.", 400);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for await (const event of runAgent({ image, text, exampleId })) {
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
  });
}
