"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { cn } from "@/lib/cn";
import { formatMAD } from "@/lib/format";
import { ACTIVITY_CATS, activityPrice, usesQty, type Activity, type ActivityCat } from "@/lib/activities";
import { autoSaveActivities, saveActivities } from "./actions";

/** Grosses tuiles à toucher : une touche = choisi. Les stands demandent le nombre de personnes, les ateliers le nombre d'enfants. */
export function ActivityPicker({ eventId, catalog, initial, guests, showPrices }: {
  eventId: string; catalog: Activity[]; initial: Record<string, number>; guests: number; showPrices: boolean;
}) {
  const [picked, setPicked] = useState<Record<string, number>>(initial);
  const [cat, setCat] = useState<ActivityCat>("stand");
  const [saved, setSaved] = useState<"" | "saving" | "ok" | "err">("");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSaved("saving");
    const t = setTimeout(() => {
      autoSaveActivities(eventId, Object.entries(picked).map(([code, qty]) => ({ code, qty })))
        .then((r) => setSaved(r.ok ? "ok" : "err")).catch(() => setSaved("err"));
    }, 600);
    return () => clearTimeout(t);
  }, [picked, eventId]);
  const byCode = useMemo(() => new Map(catalog.map((a) => [a.code, a])), [catalog]);
  const total = Object.entries(picked).reduce((s, [c, q]) => { const a = byCode.get(c); return a ? s + activityPrice(a, q) : s; }, 0);
  const count = (k: ActivityCat) => Object.keys(picked).filter((c) => byCode.get(c)?.category === k).length;
  const toggle = (a: Activity) => setPicked((p) => {
    const n = { ...p };
    if (a.code in n) delete n[a.code]; else n[a.code] = usesQty(a) ? Math.max(a.category === "stand" ? 20 : 1, guests || 20) : 1;
    return n;
  });

  return (
    <ActionForm action={saveActivities} className="space-y-4">
      <input type="hidden" name="event_id" value={eventId} />
      {Object.entries(picked).map(([c, q]) => (
        <span key={c}><input type="hidden" name="code" value={c} /><input type="hidden" name={`qty_${c}`} value={q} /></span>
      ))}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ACTIVITY_CATS.map((c) => (
          <button key={c.key} type="button" onClick={() => setCat(c.key)}
            className={cn("flex min-h-16 items-center gap-2 rounded-2xl px-3 py-2 text-start text-base font-bold ring-2 transition active:scale-[0.97]",
              cat === c.key ? "bg-ink text-ivory ring-ink" : `${c.cls} text-ink`)}>
            <span className="text-2xl">{c.emoji}</span>
            <span className="min-w-0 leading-tight">{c.label}{count(c.key) > 0 && <span className="block text-xs font-semibold opacity-80">{count(c.key)} choisi(s)</span>}</span>
          </button>
        ))}
      </div>

      <ul className="grid gap-2 sm:grid-cols-2">
        {catalog.filter((a) => a.category === cat).map((a) => {
          const on = a.code in picked;
          const q = picked[a.code] ?? 0;
          const info = ACTIVITY_CATS.find((c) => c.key === a.category);
          return (
            <li key={a.code} className={cn("rounded-2xl ring-2 transition", on ? "bg-teal-50 ring-teal-500" : "bg-paper ring-line")}>
              <button type="button" onClick={() => toggle(a)} className="flex w-full items-center gap-3 px-4 py-3 text-start active:scale-[0.98]">
                <span className="text-3xl">{a.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold leading-tight">{a.name}</span>
                  {showPrices && a.price != null && (
                    <span className="block text-sm text-ink-600">
                      {a.flat ? `${formatMAD(a.price)} forfait` : a.category === "atelier" ? `${formatMAD(a.price)} / enfant` : a.category === "stand" ? `${formatMAD(a.price)} jusqu'à 20 pers. · +${a.per_person} DH / pers.` : `${a.from_price ? "à partir de " : ""}${formatMAD(a.price)}`}
                    </span>
                  )}
                </span>
                <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg font-bold", on ? "bg-teal-600 text-white" : "bg-sand-100 text-ink-300")}>{on ? "✓" : "+"}</span>
              </button>
              {on && usesQty(a) && (
                <div className="flex items-center gap-3 border-t border-teal-200 px-4 py-2">
                  <span className="text-sm font-semibold">Pour combien de {info?.qtyLabel} ?</span>
                  <button type="button" aria-label="Moins" onClick={() => setPicked((p) => ({ ...p, [a.code]: Math.max(1, q - 1) }))} className="h-11 w-11 rounded-xl bg-paper text-xl font-bold ring-1 ring-line">−</button>
                  <input type="number" inputMode="numeric" min={1} value={q} onChange={(e) => setPicked((p) => ({ ...p, [a.code]: Math.max(1, Number(e.target.value) || 1) }))}
                    className="h-11 w-20 rounded-xl bg-paper text-center text-lg font-bold ring-1 ring-line" />
                  <button type="button" aria-label="Plus" onClick={() => setPicked((p) => ({ ...p, [a.code]: q + 1 }))} className="h-11 w-11 rounded-xl bg-paper text-xl font-bold ring-1 ring-line">+</button>
                  {showPrices && <span className="ms-auto text-sm font-bold tabular-nums">{formatMAD(activityPrice(a, q))}</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-20 z-20 rounded-2xl bg-paper/95 px-4 py-3 shadow-card ring-2 ring-teal-500 backdrop-blur lg:bottom-4">
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1 text-base font-bold">{Object.keys(picked).length} choisi(s){saved && <span className={cn("ms-2 text-sm", saved === "err" ? "text-clay-700" : "text-sage-700")}>{saved === "saving" ? "· enregistrement…" : saved === "ok" ? "· enregistré ✓" : "· pas enregistré, touchez Enregistrer"}</span>}{showPrices && total > 0 && <span className="block text-sm font-semibold text-ink-600">Total brochure : {formatMAD(total)}</span>}</span>
          <SubmitButton size="lg">Terminé</SubmitButton>
        </div>
      </div>
    </ActionForm>
  );
}
