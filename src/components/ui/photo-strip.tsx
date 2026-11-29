"use client";

import { useState } from "react";
import { X } from "lucide-react";

/** Petites photos alignées ; un toucher ouvre la photo en grand. */
export function PhotoStrip({ photos, alt, size = "md" }: { photos: string[]; alt: string; size?: "sm" | "md" }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!photos.length) return null;
  const box = size === "sm" ? "h-12 w-12" : "h-24 w-20 sm:h-28 sm:w-24";
  return (
    <>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {photos.map((p, i) => (
          <button key={p} type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(i); }}
            className={`${box} shrink-0 overflow-hidden rounded-xl bg-sand-100 ring-1 ring-line`} aria-label={`Voir la photo ${i + 1} : ${alt}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p} alt="" loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      {open !== null && (
        <div role="dialog" aria-modal="true" aria-label={alt} onClick={() => setOpen(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/85 p-4">
          <button type="button" onClick={() => setOpen(null)} className="absolute end-4 top-4 rounded-full bg-white/90 p-3 text-ink-900" aria-label="Fermer">
            <X className="h-6 w-6" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[open]} alt={alt} className="max-h-[80vh] max-w-full rounded-2xl object-contain" onClick={(e) => e.stopPropagation()} />
          {photos.length > 1 && (
            <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
              {photos.map((p, i) => (
                <button key={p} type="button" onClick={() => setOpen(i)} aria-label={`Photo ${i + 1}`}
                  className={`h-3 w-3 rounded-full ${i === open ? "bg-white" : "bg-white/40"}`} />
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
