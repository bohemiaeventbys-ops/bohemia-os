"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/cn";

/** Carte repliée : on ne voit que son titre (et ce qui est marqué data-keep), avec un bouton « Afficher ».
 *  Si la carte n'est pas affichée (composant vide), le bouton disparaît aussi. */
export function FoldCard({ children, open: initial = false, id }: { children: ReactNode; open?: boolean; id?: string }) {
  const [open, setOpen] = useState(initial);
  return (
    <div id={id} className={cn("fold-wrap scroll-mt-24", !open && "fold-closed")}>
      {children}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className={cn("mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-bold ring-1",
          open ? "bg-sand-50 text-ink-500 ring-line" : "bg-mist-50 text-mist-700 ring-mist-200")}>
        {open ? <><ChevronUp className="h-5 w-5" /> Masquer</> : <><ChevronDown className="h-5 w-5" /> Afficher</>}
      </button>
    </div>
  );
}
