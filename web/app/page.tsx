import { DropZone } from "@/components/DropZone";
import { corpus } from "@/lib/corpus";
import { hasGemini, hasQdrant } from "@/lib/env";
import { examples } from "@/lib/examples";

export default function Home() {
  const vision = hasGemini();
  const guides = new Set(corpus.map((p) => p.doc_id)).size;
  return (
    <div className="relative">
      <div className="bg-grid pointer-events-none absolute inset-0 -z-10 opacity-60" />
      <section className="mx-auto flex max-w-3xl flex-col items-center px-4 pt-10 pb-16 sm:pt-14">
        <span className="mb-4 rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground">
          {guides} repair guides · {corpus.length} pages · Prusa i3 3D printers
        </span>
        <h1 className="text-center text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Snap it. Find the page. <span className="text-brand">Fix it.</span>
        </h1>
        <p className="mt-4 mb-10 max-w-xl text-center text-muted-foreground text-balance">
          FixLens reads your photo, finds the exact repair-guide step, highlights the part to look at, and walks you
          through the fix — one checkable step at a time.
        </p>
        <DropZone examples={examples.map(({ id, label, image }) => ({ id, label, image }))} visionEnabled={vision} />
        {!vision && (
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Running in local mode: {hasQdrant() ? "Qdrant search" : "on-device keyword search"}, no Gemini key yet — so
            text descriptions and example photos work; uploaded photos don&apos;t.
          </p>
        )}
      </section>
    </div>
  );
}
