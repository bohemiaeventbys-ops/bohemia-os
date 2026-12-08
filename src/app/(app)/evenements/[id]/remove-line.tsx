"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { removeEventLine } from "../../stock/actions";

/** Petite corbeille sur une ligne du matériel : demande confirmation, puis retire l'article de l'événement. */
export function RemoveLineButton({ eventId, itemId, name }: { eventId: string; itemId: string; name: string }) {
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!ask) return (
    <button type="button" onClick={() => { setErr(null); setAsk(true); }} aria-label={`Supprimer ${name}`} title="Supprimer de la liste"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-clay-600 ring-1 ring-clay-200 hover:bg-clay-50">
      <Trash2 className="h-5 w-5" />
    </button>
  );
  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <p className="text-xs font-bold text-clay-700">Retirer de l&apos;événement ?</p>
      <div className="flex gap-1">
        <button type="button" disabled={pending} onClick={() => start(async () => {
          const r = await removeEventLine(eventId, itemId);
          if (!r.ok) setErr(r.error); else { setAsk(false); router.refresh(); }
        })} className="flex h-10 items-center gap-1 rounded-xl bg-clay-600 px-3 text-sm font-bold text-white">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />} Oui
        </button>
        <button type="button" onClick={() => setAsk(false)} className="h-10 rounded-xl bg-sand-100 px-3 text-sm font-bold">Non</button>
      </div>
      {err && <p className="max-w-48 text-end text-xs font-semibold text-clay-700">{err}</p>}
    </div>
  );
}
