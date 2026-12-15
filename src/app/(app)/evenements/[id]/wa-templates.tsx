"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, MessageCircle } from "lucide-react";
import { TEMPLATES, waLink, type TemplateKey } from "@/lib/whatsapp";
import { logWhatsapp } from "../../appels/actions";

/** Messages courts prêts à copier dans WhatsApp. Douae envoie elle-même, puis « C'est envoyé ». */
export function WaTemplates({ eventId, phone, texts, sent, hasPendingDesign }: {
  eventId: string; phone: string | null; texts: Record<TemplateKey, string>; sent: Record<string, string | null>; hasPendingDesign: boolean;
}) {
  const [open, setOpen] = useState<TemplateKey | null>(null);
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const choose = (k: TemplateKey) => { setOpen(k); setText(texts[k]); setCopied(false); setErr(null); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setErr("Copie impossible : sélectionnez le texte et copiez-le."); }
  };
  const markSent = () => start(async () => {
    if (!open) return;
    const r = await logWhatsapp(eventId, open, text, true);
    if (!r.ok) { setErr(r.error ?? "Erreur"); return; }
    setOpen(null);
    router.refresh();
  });
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold">Messages WhatsApp prêts</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {TEMPLATES.map((t) => (
          <button key={t.key} type="button" onClick={() => choose(t.key)}
            className={`flex min-h-12 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold text-white ${t.tone} ${open === t.key ? "ring-4 ring-offset-1 ring-ink/30" : ""}`}>
            <span className="text-lg">{t.emoji}</span>
            <span className="flex-1">{t.label}{t.key === "design_a_valider" && !hasPendingDesign && <span className="block text-[11px] font-normal opacity-90">(aucun design en attente : lien de suivi)</span>}</span>
            {sent[t.key] && <span className="rounded-full bg-white/25 px-2 py-0.5 text-[11px]">✓ envoyé</span>}
          </button>
        ))}
      </div>
      {open && (
        <div className="space-y-2 rounded-2xl bg-sage-50 p-3 ring-1 ring-sage-200">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className="field text-[15px]" />
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={copy} className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border-2 border-line bg-paper font-bold"><Copy className="h-4 w-4" /> {copied ? "Copié ✓" : "Copier"}</button>
            <a href={waLink(phone, text)} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-sage-600 font-bold text-white"><MessageCircle className="h-4 w-4" /> Ouvrir WhatsApp</a>
            <button type="button" disabled={pending} onClick={markSent} className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-olive-700 font-bold text-white"><Check className="h-4 w-4" /> {pending ? "…" : "C'est envoyé"}</button>
          </div>
          {err && <p className="text-sm font-semibold text-clay-700">{err}</p>}
        </div>
      )}
    </div>
  );
}
