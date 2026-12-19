"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { ArrowRightIcon, CameraIcon, ImageUpIcon, Loader2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ACCEPTED, prepareImage } from "@/lib/client/image";
import { newRunId, saveRun, type RunInput } from "@/lib/client/runStore";
import { cn } from "@/lib/utils";

interface ExampleThumb {
  id: string;
  label: string;
  image: string;
}

export function DropZone({ examples, visionEnabled }: { examples: ExampleThumb[]; visionEnabled: boolean }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(
    (input: RunInput) => {
      setBusy(true);
      const id = newRunId();
      saveRun(id, { input });
      router.push(`/fix/${id}`);
    },
    [router],
  );

  const accept = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setImage(await prepareImage(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that photo.");
    }
  }, []);

  // Paste a screenshot/photo from the clipboard anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) void accept(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [accept]);

  const canSubmit = (image && visionEnabled) || text.trim().length > 2;
  const submit = () => {
    if (!canSubmit) return;
    start({ image: image && visionEnabled ? image : undefined, text: text.trim() || undefined });
  };

  return (
    <div className="w-full space-y-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void accept(e.dataTransfer.files[0]);
        }}
        className={cn(
          "relative overflow-hidden rounded-3xl border-2 border-dashed bg-card/60 p-2 shadow-sm transition-colors",
          dragging ? "border-brand bg-brand/5" : "border-border hover:border-foreground/25",
        )}
      >
        {image ? (
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-muted sm:aspect-[21/9]">
            {/* eslint-disable-next-line @next/next/no-img-element -- local data URL preview */}
            <img src={image} alt="Your photo" className="size-full object-contain" />
            <Button
              variant="secondary"
              size="icon"
              aria-label="Remove photo"
              className="absolute top-3 right-3 rounded-full"
              onClick={() => setImage(null)}
            >
              <XIcon />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-4 rounded-2xl text-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:aspect-[21/9]"
          >
            <span className="grid size-16 place-items-center rounded-2xl bg-brand/10 text-brand">
              <ImageUpIcon className="size-8" />
            </span>
            <span className="text-xl font-semibold tracking-tight sm:text-2xl">Drop a photo of what&apos;s broken</span>
            <span className="text-sm text-muted-foreground">
              or click to choose · paste with <kbd className="rounded border px-1 font-mono text-xs">⌘V</kbd> · JPG, PNG,
              WebP up to 5 MB
            </span>
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPTED.join(",")}
          className="hidden"
          onChange={(e) => void accept(e.target.files?.[0])}
        />
        <input
          ref={cameraInput}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => void accept(e.target.files?.[0])}
        />
      </motion.div>

      {image && !visionEnabled && (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
          Photo reading turns on once a Gemini API key is added. For now, describe the problem below or try an example.
        </p>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}

      <div className="flex flex-col gap-3 sm:flex-row">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
          placeholder="Describe the problem — e.g. “Prusa MK3 nozzle is clogged, nothing comes out”"
          className="min-h-12 flex-1 resize-none"
          rows={2}
          maxLength={500}
        />
        <div className="flex gap-2 sm:flex-col">
          <Button size="lg" className="flex-1 bg-brand text-brand-foreground hover:bg-brand/90" disabled={!canSubmit || busy} onClick={submit}>
            {busy ? <Loader2Icon className="animate-spin" /> : <ArrowRightIcon />}
            Find the fix
          </Button>
          <Button size="lg" variant="outline" className="flex-1 sm:hidden" onClick={() => cameraInput.current?.click()}>
            <CameraIcon /> Camera
          </Button>
        </div>
      </div>

      <div>
        <p className="mb-3 text-sm text-muted-foreground">Or try an example photo</p>
        <div className="grid grid-cols-3 gap-3">
          {examples.map((ex, i) => (
            <motion.button
              key={ex.id}
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.06 }}
              whileHover={{ y: -2 }}
              disabled={busy}
              onClick={() => start({ example: ex.id })}
              className="group overflow-hidden rounded-2xl border bg-card text-left shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                <Image
                  src={ex.image}
                  alt={ex.label}
                  fill
                  sizes="(max-width: 640px) 33vw, 240px"
                  className="object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <p className="px-3 py-2 text-xs font-medium sm:text-sm">{ex.label}</p>
            </motion.button>
          ))}
        </div>
      </div>
    </div>
  );
}
