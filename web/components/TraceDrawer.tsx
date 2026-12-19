"use client";

import { motion } from "motion/react";
import { BrainIcon, CameraIcon, CrosshairIcon, DatabaseIcon, ListTreeIcon, SearchIcon, ShieldCheckIcon } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { TraceEvent, TraceStepName } from "@/lib/types";
import { ConfidenceBadge } from "./ConfidenceBadge";

const META: Record<TraceStepName, { label: string; icon: typeof CameraIcon }> = {
  read: { label: "Read photo", icon: CameraIcon },
  plan: { label: "Plan queries", icon: ListTreeIcon },
  search: { label: "Search manuals", icon: SearchIcon },
  verify: { label: "Verify match", icon: ShieldCheckIcon },
  locate: { label: "Locate region", icon: CrosshairIcon },
  cache: { label: "Cache hit", icon: DatabaseIcon },
};

export const PIPELINE: TraceStepName[] = ["read", "plan", "search", "verify", "locate"];

export function TraceTimeline({ events, running }: { events: TraceEvent[]; running: boolean }) {
  const total = events.reduce((s, e) => s + e.ms, 0);
  const tokens = events.reduce((s, e) => s + e.tokens, 0);
  const pending = running ? PIPELINE.filter((s) => !events.some((e) => e.step === s)).slice(0, 1) : [];
  return (
    <div className="space-y-1">
      <ol className="relative space-y-4 border-l pl-5">
        {events.map((e, i) => {
          const { label, icon: Icon } = META[e.step];
          return (
            <motion.li
              key={`${e.step}-${i}`}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              className="relative"
            >
              <span className="absolute top-0.5 -left-[29px] grid size-5 place-items-center rounded-full border bg-background">
                <Icon className="size-3" />
              </span>
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {label}
                <span className="font-mono text-xs font-normal text-muted-foreground">{e.ms} ms</span>
                {e.tokens > 0 && <span className="font-mono text-xs font-normal text-muted-foreground">{e.tokens} tok</span>}
                {e.confidence !== null && e.step === "verify" && <ConfidenceBadge value={e.confidence} />}
              </div>
              <p className="mt-0.5 text-xs break-words text-muted-foreground">{e.detail}</p>
            </motion.li>
          );
        })}
        {pending.map((step) => {
          const { label, icon: Icon } = META[step];
          return (
            <li key={step} className="relative animate-pulse">
              <span className="absolute top-0.5 -left-[29px] grid size-5 place-items-center rounded-full border bg-background">
                <Icon className="size-3" />
              </span>
              <span className="text-sm text-muted-foreground">{label}…</span>
            </li>
          );
        })}
      </ol>
      {!running && events.length > 0 && (
        <p className="pt-3 text-xs text-muted-foreground">
          Total {total} ms · {tokens} tokens
        </p>
      )}
    </div>
  );
}

export function TraceDrawer({
  open,
  onOpenChange,
  events,
  running,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  events: TraceEvent[];
  running: boolean;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <BrainIcon className="size-4" /> Agent trace
          </SheetTitle>
          <SheetDescription>read → plan → search → verify → locate, with timings</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto px-6 pb-6">
          <TraceTimeline events={events} running={running} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
