"use client";
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Plusieurs photos d'un article : on glisse avec le doigt ou on touche les flèches. */
export function PhotoCarousel({ urls, alt }: { urls: string[]; alt: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const go = (n: number) => {
    const el = box.current; if (!el) return;
    const k = (n + urls.length) % urls.length;
    el.scrollTo({ left: k * el.clientWidth, behavior: "smooth" });
  };
  return (
    <div className="relative h-full w-full">
      <div ref={box} onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="flex h-full w-full snap-x snap-mandatory overflow-x-auto bg-white [scrollbar-width:none]">
        {urls.map((u, k) => (
          <a key={u} href={u} target="_blank" rel="noreferrer" className="h-full w-full shrink-0 snap-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img loading="lazy" decoding="async" src={u} alt={`${alt} — photo ${k + 1}`} className="h-full w-full object-contain" />
          </a>
        ))}
      </div>
      <button type="button" aria-label="Photo précédente" onClick={() => go(i - 1)} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 shadow ring-1 ring-black/10"><ChevronLeft className="h-5 w-5" /></button>
      <button type="button" aria-label="Photo suivante" onClick={() => go(i + 1)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 shadow ring-1 ring-black/10"><ChevronRight className="h-5 w-5" /></button>
      <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5">
        {urls.map((u, k) => <span key={u} className={`h-2 w-2 rounded-full ${k === i ? "bg-ink" : "bg-black/20"}`} />)}
      </div>
    </div>
  );
}
