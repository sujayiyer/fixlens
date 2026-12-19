"use client";

import { AnimatePresence, motion } from "motion/react";
import { CheckIcon, ShieldAlertIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { FixCard } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Props {
  card: FixCard;
  index: number;
  total: number;
  isMatched: boolean;
  hasSafety: boolean;
  busy: boolean;
  onAnswer: (event: "worked" | "didnt_work") => void;
}

export function StepCard({ card, index, total, isMatched, hasSafety, busy, onAnswer }: Props) {
  const safety = card.kind === "safety";
  // The optional safety card comes first and isn't one of the guide's steps.
  const offset = hasSafety ? 1 : 0;
  const progressLabel = safety ? "Before you start" : `Step ${index + 1 - offset} of ${total - offset}`;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{progressLabel}</span>
        <span>{Math.round((index / total) * 100)}% done</span>
      </div>
      <Progress value={(index / total) * 100} aria-label="Fix progress" />
      <AnimatePresence mode="wait">
        <motion.article
          key={card.id}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.25 }}
          className={cn(
            "rounded-2xl border bg-card p-5 shadow-sm",
            safety && "border-warn/50 bg-warn/8",
            isMatched && !safety && "ring-2 ring-brand/40",
          )}
        >
          <header className="mb-3 flex items-start justify-between gap-3">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              {safety && <ShieldAlertIcon className="size-5 text-warn" />}
              {card.title}
            </h2>
            {isMatched && !safety && (
              <span className="shrink-0 rounded-full bg-brand/12 px-2 py-0.5 text-xs font-medium text-brand">
                Matches your photo
              </span>
            )}
          </header>
          <ol className="space-y-2 text-sm leading-relaxed">
            {card.lines.map((line, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground">
                  {i + 1}
                </span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
          <footer className="mt-5 space-y-3 border-t pt-4">
            <p className="text-sm font-medium">{card.checkQuestion}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => onAnswer("worked")} className="bg-ok text-white hover:bg-ok/90">
                <CheckIcon /> {safety ? "Yes, it's safe" : "Worked"}
                <kbd className="ml-1 rounded bg-white/20 px-1 font-mono text-[10px]">W</kbd>
              </Button>
              {!safety && (
                <Button disabled={busy} variant="outline" onClick={() => onAnswer("didnt_work")}>
                  <XIcon /> Didn&apos;t work
                  <kbd className="ml-1 rounded bg-muted px-1 font-mono text-[10px]">D</kbd>
                </Button>
              )}
            </div>
          </footer>
        </motion.article>
      </AnimatePresence>
    </div>
  );
}
