// Fix mode: turns a guide into step cards and walks them.
// Worked → next card (or done). Didn't work → switch to the next alternative guide.
import { getDocPages, getPage } from "../corpus";
import type { FixCard, FixEvent, FixState, Page, SafetyFlag } from "../types";

const SAFETY_TEXT: Record<SafetyFlag, string> = {
  mains: "Switch the device off and unplug it from mains power.",
  heat: "Let hot parts (nozzle, heater block, heated bed) cool down before touching them — unless a step explicitly asks you to heat them.",
  battery: "Disconnect the battery and keep metal tools away from its terminals.",
};

function safetyCard(docId: string, flags: SafetyFlag[]): FixCard {
  const order: SafetyFlag[] = ["mains", "battery", "heat"];
  return {
    id: `${docId}-safety`,
    kind: "safety",
    pageId: null,
    title: "Safety first",
    lines: order.filter((f) => flags.includes(f)).map((f) => SAFETY_TEXT[f]),
    checkQuestion: "Is it safe to start?",
    regionId: null,
  };
}

function stepCard(page: Page, isLast: boolean): FixCard {
  const ownQuestion = page.steps.find((s) => s.check_question)?.check_question;
  return {
    id: page.id,
    kind: "step",
    pageId: page.id,
    title: page.title.startsWith("Step") ? page.title : `Step ${page.page_no}: ${page.title}`,
    lines: page.steps.map((s) => s.text),
    checkQuestion: ownQuestion ?? (isLast ? "Did that fix the problem?" : "Done with this step?"),
    regionId: page.steps.find((s) => s.image_region_id)?.image_region_id ?? page.regions[0]?.id ?? null,
  };
}

export function buildCards(docId: string): FixCard[] {
  const pages = getDocPages(docId);
  const flags = [...new Set(pages.flatMap((p) => p.safety))];
  const cards = pages.map((p, i) => stepCard(p, i === pages.length - 1));
  return flags.length ? [safetyCard(docId, flags), ...cards] : cards;
}

export function startFix(matchedPageId: string, alternatives: string[]): FixState {
  const page = getPage(matchedPageId);
  if (!page) throw new Error(`Unknown page ${matchedPageId}`);
  return {
    docId: page.doc_id,
    matchedPageId,
    cards: buildCards(page.doc_id),
    index: 0,
    status: "active",
    alternatives: alternatives.filter((id) => getPage(id)?.doc_id !== page.doc_id),
    history: [],
  };
}

export function advance(state: FixState, event: FixEvent): FixState {
  if (state.status !== "active") return state;
  const card = state.cards[state.index];
  const history = [...state.history, { cardId: card.id, outcome: event }];

  if (event === "worked") {
    const done = state.index >= state.cards.length - 1;
    return { ...state, history, index: done ? state.index : state.index + 1, status: done ? "done" : "active" };
  }
  if (card.kind === "safety") return { ...state, history }; // can't skip safety
  const [next, ...rest] = state.alternatives;
  if (!next) return { ...state, history, status: "escalated" };
  return { ...startFix(next, rest), history };
}

export function currentCard(state: FixState): FixCard {
  return state.cards[state.index];
}
