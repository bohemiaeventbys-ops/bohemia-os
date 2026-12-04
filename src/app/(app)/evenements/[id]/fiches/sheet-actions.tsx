"use client";

import { useState } from "react";
import { Copy, MessageCircle, Printer, Share2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

/** Copier, WhatsApp, partager avec les photos, PDF. */
export function SheetActions({ sheetKey, text, wa, photos }: { sheetKey: string; text: string; wa: string | null; photos: string[] }) {
  const [msg, setMsg] = useState<string | null>(null);
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(null), 3000); };

  async function copy() {
    try { await navigator.clipboard.writeText(text); flash("Texte copié ✅ Collez-le dans WhatsApp."); } catch { flash("Copie impossible : sélectionnez le texte à la main."); }
  }
  async function share() {
    try {
      const files: File[] = [];
      for (const [i, u] of photos.slice(0, 4).entries()) {
        const b = await (await fetch(u)).blob();
        files.push(new File([b], `inspiration-${i + 1}.jpg`, { type: b.type || "image/jpeg" }));
      }
      const data: ShareData = files.length && navigator.canShare?.({ files }) ? { files, text } : { text };
      await navigator.share(data);
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") { await copy(); }
    }
  }
  function pdf() {
    const el = document.getElementById(`sheet-${sheetKey}`);
    document.documentElement.dataset.printOnly = "1";
    el?.classList.add("print-me");
    const done = () => { delete document.documentElement.dataset.printOnly; el?.classList.remove("print-me"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    setTimeout(() => window.print(), 50);
  }

  return (
    <div className="print:hidden">
      <div className="flex flex-wrap gap-2">
        {wa && <a href={`${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className={buttonClass("success", "lg")}><MessageCircle className="h-5 w-5" /> WhatsApp</a>}
        <button type="button" onClick={share} className={buttonClass("primary", "lg")}><Share2 className="h-5 w-5" /> Envoyer avec les photos</button>
        <button type="button" onClick={copy} className={buttonClass("secondary", "lg")}><Copy className="h-5 w-5" /> Copier</button>
        <button type="button" onClick={pdf} className={buttonClass("secondary", "lg")}><Printer className="h-5 w-5" /> PDF</button>
      </div>
      {msg && <p className="mt-2 text-sm font-semibold text-sage-700">{msg}</p>}
    </div>
  );
}
