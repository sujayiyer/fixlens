"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from "motion/react";
import { FocusIcon, MinusIcon, PlusIcon, ScanIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Page, Region } from "@/lib/types";

const MAX_ZOOM = 2.4;
const EASE = [0.22, 1, 0.36, 1] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Zoom/pan image viewer that slides in, zooms to `region` and pulses a highlight box over it. */
export function PageViewer({ page, region }: { page: Page; region: Region | null }) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState(4 / 3);
  const scale = useMotionValue(1);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const borderWidth = useTransform(scale, (s) => 2.5 / s);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const moveTo = useCallback(
    (s: number, tx: number, ty: number) => {
      const maxX = ((s - 1) * size.w) / 2;
      const maxY = ((s - 1) * size.h) / 2;
      const opts = { duration: 0.8, ease: EASE };
      animate(scale, s, opts);
      animate(x, clamp(tx, -maxX, maxX), opts);
      animate(y, clamp(ty, -maxY, maxY), opts);
      setZoomed(s > 1.01);
    },
    [scale, x, y, size],
  );

  const focusRegion = useCallback(() => {
    if (!region || !size.w) return moveTo(1, 0, 0);
    const [x0, y0, x1, y1] = region.bbox;
    const s = clamp(0.6 / Math.max(x1 - x0, y1 - y0), 1, MAX_ZOOM);
    moveTo(s, (0.5 - (x0 + x1) / 2) * size.w * s, (0.5 - (y0 + y1) / 2) * size.h * s);
  }, [region, size, moveTo]);

  // After the page slides in, glide to the highlighted region.
  useEffect(() => {
    scale.set(1);
    x.set(0);
    y.set(0);
    const t = setTimeout(focusRegion, 500);
    return () => clearTimeout(t);
  }, [page.id, focusRegion, scale, x, y]);

  const zoomBy = (factor: number) => {
    const s = clamp(scale.get() * factor, 1, MAX_ZOOM);
    moveTo(s, (x.get() * s) / scale.get(), (y.get() * s) / scale.get());
  };

  return (
    <div className="space-y-3">
      <AnimatePresence mode="wait">
        <motion.div
          key={page.id}
          initial={{ opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -40 }}
          transition={{ duration: 0.45, ease: EASE }}
          className="relative overflow-hidden rounded-2xl border bg-muted shadow-sm"
        >
          <div
            ref={frame}
            className="relative w-full touch-none overflow-hidden"
            style={{ aspectRatio: aspect }}
            onWheel={(e) => {
              if (!e.ctrlKey && !e.metaKey) return;
              e.preventDefault();
              zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
            }}
          >
            <motion.div
              className="absolute inset-0 origin-center"
              style={{ scale, x, y, cursor: zoomed ? "grab" : "default" }}
              drag={zoomed}
              dragMomentum={false}
              onDragEnd={() => moveTo(scale.get(), x.get(), y.get())}
              whileDrag={{ cursor: "grabbing" }}
            >
              <Image
                src={page.image_url}
                alt={`${page.doc_title} — ${page.title}`}
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 640px"
                className="pointer-events-none object-contain select-none"
                onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
              />
              {region && (
                <motion.div
                  className="absolute rounded-md border-brand"
                  style={{
                    left: `${region.bbox[0] * 100}%`,
                    top: `${region.bbox[1] * 100}%`,
                    width: `${(region.bbox[2] - region.bbox[0]) * 100}%`,
                    height: `${(region.bbox[3] - region.bbox[1]) * 100}%`,
                    borderWidth,
                    borderStyle: "solid",
                  }}
                  initial={{ opacity: 0, scale: 1.3 }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    boxShadow: [
                      "0 0 0 0px color-mix(in oklch, var(--brand) 45%, transparent)",
                      "0 0 0 10px color-mix(in oklch, var(--brand) 0%, transparent)",
                    ],
                  }}
                  transition={{
                    opacity: { delay: 0.9, duration: 0.3 },
                    scale: { delay: 0.9, duration: 0.4, ease: EASE },
                    boxShadow: { delay: 1.2, duration: 1.4, repeat: Infinity, ease: "easeOut" },
                  }}
                />
              )}
            </motion.div>
          </div>
          <div className="absolute right-2 bottom-2 flex gap-1 rounded-lg bg-background/80 p-1 shadow-sm backdrop-blur">
            <Button variant="ghost" size="icon" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)}>
              <MinusIcon />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => zoomBy(1.4)}>
              <PlusIcon />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Show whole page" onClick={() => moveTo(1, 0, 0)}>
              <ScanIcon />
            </Button>
            {region && (
              <Button variant="ghost" size="icon" aria-label="Zoom to highlighted part" onClick={focusRegion}>
                <FocusIcon />
              </Button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
      {region && (
        <p className="flex items-start gap-2 text-sm">
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" />
          <span>
            <span className="font-medium">{region.label}</span>
            {region.description && <span className="text-muted-foreground"> — {region.description}</span>}
          </span>
        </p>
      )}
      <PageAttribution page={page} />
    </div>
  );
}

export function PageAttribution({ page }: { page: Page }) {
  return (
    <p className="text-xs text-muted-foreground">
      <a href={page.source_url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
        {page.doc_title}, {page.title.toLowerCase().startsWith("step") ? page.title : `step ${page.page_no}`}
      </a>
      {page.author && <> by {page.author}</>} · {page.source === "ifixit" ? "iFixit" : "PDF manual"} · {page.license}
    </p>
  );
}
