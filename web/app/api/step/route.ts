// POST {state, event} → {state}: one transition of the fix-mode state machine.
// POST {start: {pageId, alternatives}} → {state}: start fix mode on a chosen page.
import { z } from "zod";
import { startFix } from "@/lib/agent/fixMachine";
import { next_step } from "@/lib/agent/tools";
import type { FixState } from "@/lib/types";

const cardSchema = z.object({
  id: z.string(),
  kind: z.enum(["safety", "step"]),
  pageId: z.string().nullable(),
  title: z.string(),
  lines: z.array(z.string()),
  checkQuestion: z.string(),
  regionId: z.string().nullable(),
});

const startSchema = z.object({
  start: z.object({ pageId: z.string(), alternatives: z.array(z.string()).max(20) }),
});

const stepSchema = z.object({
  event: z.enum(["worked", "didnt_work"]),
  state: z.object({
    docId: z.string(),
    matchedPageId: z.string(),
    cards: z.array(cardSchema).min(1).max(200),
    index: z.number().int().min(0),
    status: z.enum(["active", "done", "escalated"]),
    alternatives: z.array(z.string()).max(20),
    history: z.array(z.object({ cardId: z.string(), outcome: z.enum(["worked", "didnt_work"]) })).max(500),
  }),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const start = startSchema.safeParse(body);
  if (start.success) {
    try {
      return Response.json({ state: startFix(start.data.start.pageId, start.data.start.alternatives) });
    } catch {
      return Response.json({ error: "Unknown page" }, { status: 404 });
    }
  }
  const parsed = stepSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid fix state" }, { status: 400 });
  const { state, event } = parsed.data;
  if (state.index >= state.cards.length) return Response.json({ error: "Invalid step index" }, { status: 400 });
  try {
    return Response.json({ state: next_step(state as FixState, event) });
  } catch {
    return Response.json({ error: "Could not load the next guide" }, { status: 422 });
  }
}
