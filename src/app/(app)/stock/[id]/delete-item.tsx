"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { deleteItem } from "../actions";

/** Gros bouton rouge « Supprimer cet article », avec confirmation. */
export function DeleteItemButton({ id, name }: { id: string; name: string }) {
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!ask) return (
    <button type="button" onClick={() => setAsk(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-clay-600 px-4 py-3 font-bold text-white">
      <Trash2 className="h-5 w-5" /> Supprimer cet article
    </button>
  );
  return (
    <div className="space-y-2 rounded-2xl bg-clay-100 p-4 text-center">
      <p className="font-bold text-clay-700">Supprimer « {name} » ?</p>
      <div className="flex gap-2">
        <button type="button" disabled={pending} onClick={() => start(async () => {
          const r = await deleteItem(id);
          if (!r.ok) setErr(r.error); else router.push("/stock");
        })} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-clay-600 font-bold text-white">
          {pending && <Loader2 className="h-5 w-5 animate-spin" />} Oui, supprimer
        </button>
        <button type="button" onClick={() => setAsk(false)} className="min-h-12 flex-1 rounded-xl bg-white font-bold">Non</button>
      </div>
      {err && <p className="text-sm font-semibold text-clay-700">{err}</p>}
    </div>
  );
}

/** Petite poubelle rouge sur la carte d'un article (liste du stock). */
export function DeleteItemIcon({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button type="button" aria-label={`Supprimer ${name}`} disabled={pending}
      onClick={() => {
        if (!window.confirm(`Supprimer « ${name} » ?`)) return;
        start(async () => { const r = await deleteItem(id); if (!r.ok) window.alert(r.error); router.refresh(); });
      }}
      className="absolute right-2 top-2 z-10 grid h-10 w-10 place-items-center rounded-full bg-clay-600 text-white shadow-card">
      {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Trash2 className="h-5 w-5" />}
    </button>
  );
}
