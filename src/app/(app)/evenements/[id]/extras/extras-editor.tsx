"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { formatMAD } from "@/lib/format";
import type { ExtraRow } from "@/lib/extras";
import { saveEventExtras } from "./actions";

const blank = (): ExtraRow => ({ label: "", qty: 1, note: null, price: null });

/**
 * Extras : lignes libres (quoi, combien, prix si on voit les prix) + notes.
 * Avec eventId : enregistrement automatique. Sans (création) : onChange remonte les lignes au formulaire.
 */
export function ExtrasEditor({ eventId, initial, initialNotes, showPrices, onChange, notesForm }: {
  eventId: string | null; initial: ExtraRow[]; initialNotes: string | null; showPrices: boolean;
  onChange?: (rows: ExtraRow[]) => void; notesForm?: string;
}) {
  const [rows, setRows] = useState<ExtraRow[]>(initial.length ? initial : [blank()]);
  const [notes, setNotes] = useState(initialNotes ?? "");
  const [saved, setSaved] = useState<"" | "saving" | "ok" | "err">("");
  const first = useRef(true);
  const set = (i: number, p: Partial<ExtraRow>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));

  useEffect(() => {
    onChange?.(rows.filter((r) => r.label.trim()));
    if (!eventId) return;
    if (first.current) { first.current = false; return; }
    setSaved("saving");
    const t = setTimeout(() => {
      saveEventExtras(eventId, rows.filter((r) => r.label.trim()), notes).then((r) => setSaved(r.ok ? "ok" : "err")).catch(() => setSaved("err"));
    }, 900);
    return () => clearTimeout(t);
  }, [rows, notes, eventId, onChange]);

  const total = rows.reduce((a, r) => a + (r.price ?? 0) * (r.qty || 0), 0);
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="grid gap-2 rounded-2xl bg-rose-50 p-3 ring-1 ring-rose-200 sm:grid-cols-[1fr_6rem_8rem_auto]">
            <input className="field h-12" placeholder="Quoi ? ex. Fontaine à chocolat, 2 serveurs…" value={r.label} onChange={(e) => set(i, { label: e.target.value })} />
            <input className="field h-12 text-center" type="number" inputMode="decimal" min={1} aria-label="Combien" value={r.qty} onChange={(e) => set(i, { qty: Number(e.target.value) || 1 })} />
            {showPrices ? <input className="field h-12" type="number" inputMode="decimal" min={0} placeholder="Prix (DH)" value={r.price ?? ""} onChange={(e) => set(i, { price: e.target.value === "" ? null : Number(e.target.value) })} /> : <span className="hidden sm:block" />}
            <button type="button" onClick={() => setRows((x) => (x.length > 1 ? x.filter((_, k) => k !== i) : [blank()]))} className="grid h-12 w-12 place-items-center rounded-xl bg-white text-clay-700 ring-1 ring-line" aria-label="Retirer"><Trash2 className="h-5 w-5" /></button>
            <input className="field h-11 sm:col-span-4" placeholder="Détail (facultatif)" value={r.note ?? ""} onChange={(e) => set(i, { note: e.target.value })} />
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setRows((r) => [...r, blank()])} className="inline-flex h-12 items-center gap-2 rounded-xl bg-white px-4 font-bold text-rose-700 ring-2 ring-rose-300"><Plus className="h-5 w-5" /> Ajouter un extra</button>
      <label className="block">
        <span className="label">Notes</span>
        <textarea className="field resize-y" rows={3} name={notesForm ? "extras_notes" : undefined} form={notesForm} placeholder="Tout ce qu'il faut savoir en plus…" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <p className="text-sm font-semibold">
        {showPrices && total > 0 && <span>Total extras : {formatMAD(total)} · </span>}
        {saved === "saving" ? <span className="text-ink-500">enregistrement…</span> : saved === "ok" ? <span className="text-sage-700">enregistré ✓</span> : saved === "err" ? <span className="text-clay-700">pas enregistré, réessayez</span> : null}
      </p>
    </div>
  );
}
