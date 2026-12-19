"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { motion } from "motion/react";
import { ActivityIcon, ArrowLeftIcon, ExternalLinkIcon, PartyPopperIcon, RotateCcwIcon, SearchXIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dataUrlToBlob } from "@/lib/client/image";
import { loadRun, saveRun, type RunInput, type RunSnapshot } from "@/lib/client/runStore";
import { getPage } from "@/lib/corpus";
import type { AnalyzeResult, FixEvent, FixState, Page, Region, StreamEvent, TraceEvent } from "@/lib/types";
import { ConfidenceBadge } from "./ConfidenceBadge";
import { PageAttribution, PageViewer } from "./PageViewer";
import { StepCard } from "./StepCard";
import { TraceDrawer, TraceTimeline } from "./TraceDrawer";

type Phase = "running" | "done" | "error" | "missing";

async function* readNdjson(res: Response): AsyncGenerator<StreamEvent> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as StreamEvent;
    if (done) break;
  }
}

async function postStep(body: unknown): Promise<FixState> {
  const res = await fetch("/api/step", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error("step failed");
  return ((await res.json()) as { state: FixState }).state;
}

function regionFor(page: Page | undefined, regionId: string | null, fallback: Region | null): Region | null {
  if (!page) return null;
  return page.regions.find((r) => r.id === regionId) ?? fallback ?? page.regions[0] ?? null;
}

const noopSubscribe = () => () => {};

/** Session data lives in sessionStorage, so render the view only on the client. */
export function FixView() {
  const { id } = useParams<{ id: string }>();
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!isClient) return <FixSkeleton />;
  return <FixSession key={id} id={id} snapshot={loadRun(id)} />;
}

function FixSession({ id, snapshot }: { id: string; snapshot: RunSnapshot | null }) {
  const restored = snapshot?.result ?? null;
  const [phase, setPhase] = useState<Phase>(!snapshot ? "missing" : restored ? "done" : "running");
  const input = snapshot?.input ?? null;
  const [trace, setTrace] = useState<TraceEvent[]>(restored ? (snapshot?.trace ?? []) : []);
  const [result, setResult] = useState<AnalyzeResult | null>(restored);
  const [fix, setFix] = useState<FixState | null>(snapshot?.fix ?? restored?.fix ?? null);
  const [error, setError] = useState<{ message: string; retryAfter?: number } | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const run = useCallback(async (runInput: RunInput) => {
    const form = new FormData();
    if (runInput.image) form.set("image", await dataUrlToBlob(runInput.image), "photo.webp");
    if (runInput.text) form.set("text", runInput.text);
    if (runInput.example) form.set("example", runInput.example);
    const events: TraceEvent[] = [];
    try {
      const res = await fetch("/api/analyze", { method: "POST", body: form });
      for await (const event of readNdjson(res)) {
        if (event.type === "trace") {
          events.push(event.event);
          setTrace([...events]);
        } else if (event.type === "result") {
          setResult(event.result);
          setFix(event.result.fix);
          saveRun(id, { input: runInput, trace: events, result: event.result, fix: event.result.fix });
          setPhase("done");
        } else {
          setError({ message: event.message, retryAfter: event.retryAfter });
          setPhase("error");
        }
      }
    } catch {
      setError({ message: "Couldn't reach FixLens. Check your connection and try again." });
      setPhase("error");
    }
  }, [id]);

  const retry = (runInput: RunInput) => {
    setPhase("running");
    setTrace([]);
    setError(null);
    void run(runInput);
  };

  useEffect(() => {
    if (started.current || !input || restored) return;
    started.current = true;
    void run(input);
  }, [input, restored, run]);

  const answer = useCallback(
    async (event: FixEvent) => {
      if (!fix || busy || fix.status !== "active") return;
      setBusy(true);
      try {
        const next = await postStep({ state: fix, event });
        setFix(next);
        if (input && result) saveRun(id, { input, trace, result, fix: next });
      } finally {
        setBusy(false);
      }
    },
    [fix, busy, input, result, trace, id],
  );

  const openCandidate = async (pageId: string) => {
    if (!result) return;
    const alternatives = result.candidates.map((c) => c.pageId).filter((p) => p !== pageId);
    const next = await postStep({ start: { pageId, alternatives } });
    setFix(next);
  };

  // Keyboard: W = worked, D = didn't work, T = trace.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea")) return;
      const k = e.key.toLowerCase();
      if (k === "t") setTraceOpen((o) => !o);
      else if (k === "w") void answer("worked");
      else if (k === "d" && fix?.cards[fix.index]?.kind === "step") void answer("didnt_work");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answer, fix]);

  if (phase === "missing") {
    return (
      <Centered>
        <p className="text-muted-foreground">This session has expired.</p>
        <Button render={<Link href="/" />} nativeButton={false}>
          <ArrowLeftIcon /> Start over
        </Button>
      </Centered>
    );
  }

  const card = fix?.cards[fix.index];
  const page = getPage(card?.pageId ?? fix?.matchedPageId ?? result?.pageId ?? "");
  const region = regionFor(page, card?.regionId ?? null, page?.id === result?.pageId ? (result?.region ?? null) : null);

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:py-10">
      <section className="space-y-6">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" render={<Link href="/" />} nativeButton={false}>
            <ArrowLeftIcon /> New photo
          </Button>
          <Button variant="outline" size="sm" onClick={() => setTraceOpen(true)}>
            <ActivityIcon /> Trace <kbd className="rounded bg-muted px-1 font-mono text-[10px]">T</kbd>
          </Button>
        </div>

        <ReadingSummary input={input} result={result} />

        {phase === "running" && (
          <div className="rounded-2xl border bg-card p-5">
            <p className="mb-4 text-sm font-medium">Working on it…</p>
            <TraceTimeline events={trace} running />
          </div>
        )}

        {phase === "error" && error && (
          <div className="space-y-3 rounded-2xl border border-bad/40 bg-bad/8 p-5">
            <p className="text-sm">{error.message}</p>
            {error.retryAfter && <p className="text-xs text-muted-foreground">Try again in about {Math.ceil(error.retryAfter / 60)} min.</p>}
            <div className="flex gap-2">
              {input && (
                <Button variant="outline" size="sm" onClick={() => retry(input)}>
                  <RotateCcwIcon /> Retry
                </Button>
              )}
              <Button size="sm" variant="ghost" render={<Link href="/" />} nativeButton={false}>
                Describe it instead
              </Button>
            </div>
          </div>
        )}

        {phase === "done" && result?.status === "refused" && !fix && (
          <Refusal result={result} onOpen={openCandidate} />
        )}

        {fix && result?.pageId && getPage(result.pageId)?.doc_id !== fix.docId && fix.status === "active" && (
          <p className="rounded-xl border bg-muted/50 px-4 py-2.5 text-sm">
            That didn&apos;t solve it, so let&apos;s try another guide:{" "}
            <span className="font-medium">{getPage(fix.matchedPageId)?.doc_title}</span>
          </p>
        )}

        {fix && card && fix.status === "active" && (
          <StepCard
            card={card}
            index={fix.index}
            total={fix.cards.length}
            isMatched={card.pageId === fix.matchedPageId}
            hasSafety={fix.cards[0]?.kind === "safety"}
            busy={busy}
            onAnswer={(e) => void answer(e)}
          />
        )}
        {fix?.status === "done" && <Done page={page} />}
        {fix?.status === "escalated" && <Escalated page={page} />}
      </section>

      <section className="lg:sticky lg:top-20 lg:self-start">
        {page ? (
          <PageViewer page={page} region={region} />
        ) : phase === "running" ? (
          <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
        ) : null}
      </section>

      <TraceDrawer open={traceOpen} onOpenChange={setTraceOpen} events={trace} running={phase === "running"} />
    </div>
  );
}

function ReadingSummary({ input, result }: { input: RunInput | null; result: AnalyzeResult | null }) {
  if (!input) return <Skeleton className="h-20 w-full rounded-2xl" />;
  const reading = result?.reading;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-4 rounded-2xl border bg-card p-4">
      {input.image && (
        // eslint-disable-next-line @next/next/no-img-element -- local data URL
        <img src={input.image} alt="Your photo" className="size-16 shrink-0 rounded-lg object-cover" />
      )}
      <div className="min-w-0 space-y-1.5">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {reading?.via === "text" ? "You described" : "What we see"}
        </p>
        <p className="text-sm">{reading?.symptom ?? input.text ?? "Reading your photo…"}</p>
        {result && (
          <div className="flex flex-wrap items-center gap-2">
            <ConfidenceBadge value={result.confidence} />
            {reading?.model_guess && <span className="text-xs text-muted-foreground">{reading.model_guess}</span>}
            {reading?.error_code && <span className="rounded bg-muted px-1.5 font-mono text-xs">{reading.error_code}</span>}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function Refusal({ result, onOpen }: { result: AnalyzeResult; onOpen: (pageId: string) => Promise<void> }) {
  const pages = result.candidates.map((c) => getPage(c.pageId)).filter((p): p is Page => !!p);
  return (
    <div className="space-y-4 rounded-2xl border bg-card p-5">
      <div className="flex gap-3">
        <SearchXIcon className="mt-0.5 size-5 shrink-0 text-bad" />
        <div>
          <p className="font-medium">I&apos;m not confident any guide covers this.</p>
          <p className="text-sm text-muted-foreground">
            {result.mode.vision
              ? "Rather than guess, here are the closest pages I found."
              : "Without a Gemini key I can only match words, and that wasn't enough. These are the closest pages:"}
          </p>
        </div>
      </div>
      {pages.length === 0 && <p className="text-sm text-muted-foreground">Nothing related in the current guides.</p>}
      <div className="grid grid-cols-2 gap-3">
        {pages.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => void onOpen(p.id)}
            className="overflow-hidden rounded-xl border text-left transition-colors hover:border-brand/60"
          >
            <div className="relative aspect-[4/3] bg-muted">
              <Image src={p.image_url} alt={p.title} fill sizes="240px" className="object-cover" />
            </div>
            <div className="space-y-0.5 p-3">
              <p className="text-sm font-medium">{p.doc_title}</p>
              <p className="text-xs text-muted-foreground">{p.title} · open this guide</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function Done({ page }: { page?: Page }) {
  return (
    <div className="space-y-3 rounded-2xl border border-ok/40 bg-ok/8 p-5">
      <p className="flex items-center gap-2 font-semibold">
        <PartyPopperIcon className="size-5 text-ok" /> Fixed — nice work.
      </p>
      {page && <PageAttribution page={page} />}
      <Button size="sm" render={<Link href="/" />} nativeButton={false}>
        Fix something else
      </Button>
    </div>
  );
}

function Escalated({ page }: { page?: Page }) {
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-5">
      <p className="font-medium">No more guides to try for this problem.</p>
      <p className="text-sm text-muted-foreground">
        Check the full original guide and its comments, or ask the iFixit community.
      </p>
      <div className="flex flex-wrap gap-2">
        {page && (
          <Button size="sm" variant="outline" render={<a href={page.source_url} target="_blank" rel="noreferrer" />} nativeButton={false}>
            Original guide <ExternalLinkIcon />
          </Button>
        )}
        <Button size="sm" variant="ghost" render={<Link href="/" />} nativeButton={false}>
          Start over
        </Button>
      </div>
    </div>
  );
}

function FixSkeleton() {
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 lg:grid-cols-[5fr_6fr]">
      <div className="space-y-4">
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
      <Skeleton className="aspect-[4/3] rounded-2xl" />
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center gap-4 p-10">{children}</div>;
}
