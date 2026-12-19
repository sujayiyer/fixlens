import { cn } from "@/lib/utils";

export function confidenceLevel(value: number): "high" | "medium" | "low" {
  if (value >= 0.7) return "high";
  if (value >= 0.45) return "medium";
  return "low";
}

const STYLE = {
  high: "bg-ok/12 text-ok ring-ok/30",
  medium: "bg-warn/15 text-warn ring-warn/35",
  low: "bg-bad/12 text-bad ring-bad/30",
};

export function ConfidenceBadge({ value, className }: { value: number; className?: string }) {
  const level = confidenceLevel(value);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        STYLE[level],
        className,
      )}
      aria-label={`${level} confidence, ${Math.round(value * 100)} percent`}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {level[0].toUpperCase() + level.slice(1)} confidence · {Math.round(value * 100)}%
    </span>
  );
}
