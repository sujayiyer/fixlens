// Gemini calls via the Vercel AI SDK. Only used when GEMINI_API_KEY is set.
import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { APICallError, generateText, Output, type UserContent } from "ai";
import { z } from "zod";
import { env } from "./env";
import type { BBox, Page, PhotoReading } from "./types";

export class GeminiRateLimitError extends Error {
  constructor(public retryAfter: number) {
    super("Gemini free-tier limit reached");
  }
}

type Image = { data: Uint8Array; mediaType: string };
type Usage = { tokens: number };
type Parts = Exclude<UserContent, string>;

function provider() {
  if (!env.geminiKey) throw new Error("GEMINI_API_KEY is not set");
  return createGoogleGenerativeAI({ apiKey: env.geminiKey });
}

/** Run one structured call; maps 429s to GeminiRateLimitError. No retries: they burn quota. */
async function structured<T>(
  schema: z.ZodType<T>,
  content: Parts,
  model = env.geminiVisionModel,
): Promise<{ output: T } & Usage> {
  try {
    const result = await generateText({
      model: provider()(model),
      output: Output.object({ schema }),
      messages: [{ role: "user", content }],
      temperature: 0.2,
      maxRetries: 0,
    });
    return { output: result.output as T, tokens: result.usage.totalTokens ?? 0 };
  } catch (err) {
    if (APICallError.isInstance(err) && err.statusCode === 429) {
      const header = err.responseHeaders?.["retry-after"];
      throw new GeminiRateLimitError(Number(header) || 60);
    }
    throw err;
  }
}

async function pageImage(page: Page): Promise<Image> {
  const file = path.join(process.cwd(), "public", page.image_url);
  return { data: new Uint8Array(await readFile(file)), mediaType: "image/webp" };
}

// ---- read_photo -------------------------------------------------------------

const readingSchema = z.object({
  device_guess: z.string().describe("device type, e.g. '3D printer'"),
  model_guess: z.string().describe("exact model if identifiable, else ''"),
  error_code: z.string().nullable().describe("error/fault code shown on a display, or null"),
  led_state: z.string().nullable().describe("status LED colour/pattern, or null"),
  symptom: z.string().describe("one sentence: what looks broken or wrong"),
  confidence: z.number().min(0).max(1),
});

export async function readPhoto(image: Image, knownModels: string[], note?: string) {
  const prompt = [
    "You are a repair technician. Look at this photo of a device that has a problem.",
    `Known models in our manuals: ${knownModels.join(", ")}. Use one of these for model_guess only if it clearly matches.`,
    note ? `The user adds: "${note}"` : "",
    "Return JSON describing the device and the visible problem.",
  ].join("\n");
  const { output, tokens } = await structured(readingSchema, [
    { type: "image", image: image.data, mediaType: image.mediaType },
    { type: "text", text: prompt },
  ]);
  const reading: PhotoReading = { ...output, via: "gemini" };
  return { reading, tokens };
}

// ---- verify -----------------------------------------------------------------

const verifySchema = z.object({
  best_index: z.number().int().describe("0-based index of the best matching page, or -1 if none match"),
  score: z.number().min(0).max(1).describe("how confident you are that this page addresses the user's problem"),
  reason: z.string(),
});

export async function verifyMatch(userImage: Image | null, symptom: string, pages: Page[]) {
  const content: Parts = [];
  if (userImage) content.push({ type: "image", image: userImage.data, mediaType: userImage.mediaType });
  content.push({ type: "text", text: `User problem: ${symptom}\nCandidate repair-guide pages follow.` });
  for (const [i, page] of pages.entries()) {
    const img = await pageImage(page);
    content.push({ type: "text", text: `Page ${i}: ${page.doc_title} — ${page.title}. ${page.steps.map((s) => s.text).join(" ")}` });
    content.push({ type: "image", image: img.data, mediaType: img.mediaType });
  }
  content.push({ type: "text", text: "Which page best helps fix the user's problem? Return JSON." });
  return structured(verifySchema, content);
}

// ---- locate_region fallback -------------------------------------------------

const locateSchema = z.object({
  label: z.string(),
  box_2d: z.array(z.number()).length(4).describe("[ymin, xmin, ymax, xmax] normalized to 0-1000"),
});

export async function locateOnPage(page: Page, target: string) {
  const img = await pageImage(page);
  const { output, tokens } = await structured(locateSchema, [
    { type: "image", image: img.data, mediaType: img.mediaType },
    { type: "text", text: `Find "${target}" in this image. Return its bounding box.` },
  ]);
  const [y0, x0, y1, x1] = output.box_2d.map((v) => Math.min(1000, Math.max(0, v)) / 1000);
  const bbox: BBox = [x0, y0, x1, y1];
  return { label: output.label, bbox, tokens };
}
