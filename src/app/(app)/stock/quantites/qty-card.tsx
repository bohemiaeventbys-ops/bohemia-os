"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { setItemCount } from "./actions";

/** Une case par article : grande photo, nombre, − / +, « Enregistrer ». */
export function QtyCard({ id, name, code, photo, qty }: { id: string; name: string; code: string | null; photo: string | null; qty: number }) {
  const [saved, setSaved] = useState(qty);
  const [val, setVal] = useState(String(qty));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const n = Number(val);
  const valid = val.trim() !== "" && Number.isInteger(n) && n >= 0;
  const changed = valid && n !== saved;
  const save = () => start(async () => {
    const r = await setItemCount(id, n);
    if (r.ok) { setSaved(r.qty); setMsg({ ok: true, text: "✅ Enregistré" }); } else setMsg({ ok: false, text: r.error });
  });
  const bump = (d: number) => { setMsg(null); setVal(String(Math.max(0, (valid ? n : saved) + d))); };
  return (
    <div className={cn("card overflow-hidden ring-2", changed ? "ring-ochre-300" : msg?.ok ? "ring-sage-300" : "ring-transparent")}>
      <div className="aspect-square w-full bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo ? <img src={photo} alt={name} loading="lazy" decoding="async" className="h-full w-full object-contain" /> : <span className="flex h-full items-center justify-center text-5xl">📦</span>}
      </div>
      <div className="space-y-2 p-3">
        <p className="text-sm font-bold leading-snug sm:text-base">{name}</p>
        {code && <p className="text-xs text-ink-400">{code}</p>}
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => bump(-1)} aria-label="Moins" className="h-12 w-12 shrink-0 rounded-xl bg-rose-100 text-2xl font-bold text-rose-700">−</button>
          <input value={val} inputMode="numeric" aria-label="Quantité" onChange={(e) => { setMsg(null); setVal(e.target.value.replace(/[^0-9]/g, "")); }}
            className="field h-12 w-full min-w-0 text-center text-xl font-bold tabular-nums" />
          <button type="button" onClick={() => bump(1)} aria-label="Plus" className="h-12 w-12 shrink-0 rounded-xl bg-sage-100 text-2xl font-bold text-sage-700">+</button>
        </div>
        {changed && (
          <button type="button" disabled={pending} onClick={save} className="min-h-12 w-full rounded-xl bg-sage-600 text-base font-bold text-white shadow-card disabled:opacity-60">
            {pending ? "…" : "Enregistrer"}
          </button>
        )}
        {msg && !changed && <p className={cn("text-center text-sm font-bold", msg.ok ? "text-sage-700" : "text-clay-700")}>{msg.text}</p>}
      </div>
    </div>
  );
}
