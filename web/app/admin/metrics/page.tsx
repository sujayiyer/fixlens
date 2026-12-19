// /admin/metrics — latency per step, tokens, refusal rate, eval scores. Sign in with ADMIN_TOKEN.
import { Suspense } from "react";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cookies } from "next/headers";
import { Button } from "@/components/ui/button";
import { ADMIN_COOKIE, isAdminCookie } from "@/lib/admin";
import { percentile, recentRuns, type RunRecord } from "@/lib/metrics";
import type { TraceStepName } from "@/lib/types";

const STEPS: TraceStepName[] = ["read", "plan", "search", "verify", "locate", "cache"];

interface EvalResults {
  at: string;
  mode: string;
  cases: number;
  hit_at_1: number;
  hit_at_3: number;
  mean_iou: number | null;
  refusal_accuracy: number;
}

async function loadEvals(): Promise<EvalResults | null> {
  try {
    return JSON.parse(await readFile(path.join(process.cwd(), "data", "eval-results.json"), "utf8")) as EvalResults;
  } catch {
    return null;
  }
}

export default function MetricsPage(props: PageProps<"/admin/metrics">) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Metrics</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Metrics searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Metrics({ searchParams }: { searchParams: PageProps<"/admin/metrics">["searchParams"] }) {
  const [{ error }, jar] = await Promise.all([searchParams, cookies()]);
  if (!isAdminCookie(jar.get(ADMIN_COOKIE)?.value)) return <SignIn failed={Boolean(error)} />;
  const [runs, evals] = await Promise.all([recentRuns(), loadEvals()]);
  return (
    <div className="space-y-8">
      <Summary runs={runs} />
      <StepLatency runs={runs} />
      <Evals evals={evals} />
    </div>
  );
}

function SignIn({ failed }: { failed: boolean }) {
  return (
    <form action="/api/admin/login" method="post" className="flex max-w-sm flex-col gap-3">
      <label htmlFor="token" className="text-sm text-muted-foreground">
        Admin token (ADMIN_TOKEN)
      </label>
      <input
        id="token"
        name="token"
        type="password"
        autoComplete="current-password"
        required
        className="h-9 rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      {failed && <p className="text-sm text-bad">That token didn&apos;t match.</p>}
      <Button type="submit">View metrics</Button>
    </form>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function Summary({ runs }: { runs: RunRecord[] }) {
  const done = runs.filter((r) => r.status !== "error");
  const refused = done.filter((r) => r.status === "refused").length;
  const tokens = done.map((r) => r.tokens);
  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Runs (latest 500)" value={String(runs.length)} />
      <Stat label="Refusal rate" value={done.length ? pct(refused / done.length) : "—"} />
      <Stat label="Tokens / request (avg)" value={tokens.length ? String(Math.round(tokens.reduce((a, b) => a + b, 0) / tokens.length)) : "—"} />
      <Stat label="Errors" value={String(runs.length - done.length)} />
    </section>
  );
}

function StepLatency({ runs }: { runs: RunRecord[] }) {
  const rows = STEPS.map((step) => {
    const ms = runs.flatMap((r) => r.trace.filter((e) => e.step === step).map((e) => e.ms));
    return { step, n: ms.length, p50: percentile(ms, 50), p95: percentile(ms, 95) };
  }).filter((r) => r.n > 0);
  const total = runs.map((r) => r.totalMs);
  return (
    <section>
      <h2 className="mb-3 font-medium">Latency per step</h2>
      <div className="overflow-hidden rounded-2xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">Step</th>
              <th className="px-4 py-2 text-right font-medium">Count</th>
              <th className="px-4 py-2 text-right font-medium">p50 ms</th>
              <th className="px-4 py-2 text-right font-medium">p95 ms</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => (
              <tr key={r.step} className="border-t">
                <td className="px-4 py-2">{r.step}</td>
                <td className="px-4 py-2 text-right">{r.n}</td>
                <td className="px-4 py-2 text-right">{r.p50}</td>
                <td className="px-4 py-2 text-right">{r.p95}</td>
              </tr>
            ))}
            <tr className="border-t font-medium">
              <td className="px-4 py-2">total</td>
              <td className="px-4 py-2 text-right">{total.length}</td>
              <td className="px-4 py-2 text-right">{percentile(total, 50)}</td>
              <td className="px-4 py-2 text-right">{percentile(total, 95)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="mt-2 text-xs text-muted-foreground">No runs recorded yet.</p>}
    </section>
  );
}

function Evals({ evals }: { evals: EvalResults | null }) {
  return (
    <section>
      <h2 className="mb-3 font-medium">Latest eval</h2>
      {evals ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="hit@1" value={pct(evals.hit_at_1)} />
            <Stat label="hit@3" value={pct(evals.hit_at_3)} />
            <Stat label="Mean region IoU" value={evals.mean_iou === null ? "n/a" : evals.mean_iou.toFixed(2)} />
            <Stat label="Correct refusals" value={pct(evals.refusal_accuracy)} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {evals.cases} cases · mode: {evals.mode} · {new Date(evals.at).toLocaleString("en-GB")}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No eval results yet — run <code>node evals/run_evals.ts</code>.</p>
      )}
    </section>
  );
}
