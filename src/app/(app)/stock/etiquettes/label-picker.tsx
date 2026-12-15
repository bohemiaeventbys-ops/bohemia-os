"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setTrackUnits } from "./actions";

type It = { id: string; name: string; ref: string; track: boolean; cat: string | null; photo: string | null; total: number; units: number };

export function LabelPicker({ items, categories, canManage }: { items: It[]; categories: { id: string; name: string }[]; canManage: boolean }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const router = useRouter();
  const list = useMemo(() => items.filter((i) => (!cat || i.cat === cat) && (!q || `${i.name} ${i.ref}`.toLowerCase().includes(q.toLowerCase()))), [items, q, cat]);
  const count = items.filter((i) => sel.has(i.id)).reduce((a, i) => a + (i.track ? Math.max(i.units, 1) : 1), 0);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const href = `/api/etiquettes?id=${[...sel].join(",")}`;
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap gap-2 p-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher (nom ou M-0042)" className="field h-12 min-w-0 flex-1" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="field h-12"><option value="">Toutes catégories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <button type="button" onClick={() => setSel((s) => new Set([...s, ...list.map((i) => i.id)]))} className="h-12 rounded-xl bg-sand-100 px-3 font-semibold">Tout cocher</button>
        <button type="button" onClick={() => setSel(new Set())} className="h-12 rounded-xl px-3 font-semibold text-ink-500">Vider</button>
      </div>
      <ul className="card divide-y divide-line">
        {list.map((i) => (
          <li key={i.id} className={`flex items-center gap-3 px-4 py-2.5 ${sel.has(i.id) ? "bg-rose-50" : ""}`}>
            <input type="checkbox" checked={sel.has(i.id)} onChange={() => toggle(i.id)} className="h-6 w-6 shrink-0" aria-label={i.name} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {i.photo ? <img src={i.photo} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="h-12 w-12 rounded-lg bg-sand-100" />}
            <button type="button" onClick={() => toggle(i.id)} className="min-w-0 flex-1 text-left">
              <b className="block truncate">{i.name}</b>
              <span className="text-sm text-ink-500"><b className="text-rose-700">{i.ref}</b> · {i.track ? `${i.units} pièce(s) à l'unité` : `lot de ${i.total}`}</span>
            </button>
            {canManage && (
              <button type="button" disabled={pending} onClick={() => start(async () => { const r = await setTrackUnits(i.id, !i.track); if (!r.ok) alert(r.error); router.refresh(); })}
                className={`shrink-0 rounded-xl px-2.5 py-2 text-xs font-bold ${i.track ? "bg-plum-100 text-plum-700" : "bg-sand-100 text-ink-600"}`}>
                {i.track ? "À l'unité ✓" : "Suivre à l'unité"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="sticky bottom-24 z-10 lg:bottom-4">
        <a href={sel.size ? href : undefined} aria-disabled={!sel.size}
          className={`flex min-h-14 items-center justify-center rounded-2xl text-lg font-bold text-white shadow-pop ${sel.size ? "bg-rose-600" : "pointer-events-none bg-ink-300"}`}>
          🖨️ Imprimer {count} étiquette(s) (PDF)
        </a>
      </div>
    </div>
  );
}
