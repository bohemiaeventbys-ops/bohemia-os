"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decideExpense, deleteExpense } from "./actions";

export function DecideButtons({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const go = (ok: boolean) => start(async () => {
    const note = ok ? undefined : window.prompt("Motif du refus ?") ?? undefined;
    const r = await decideExpense(id, ok, note);
    if (!r.ok) setErr(r.error ?? "Erreur"); else router.refresh();
  });
  return (
    <span className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} onClick={() => go(true)} className="rounded-xl bg-sage-600 px-3 py-2 text-sm font-bold text-white">Valider</button>
      <button type="button" disabled={pending} onClick={() => go(false)} className="rounded-xl bg-clay-100 px-3 py-2 text-sm font-bold text-clay-700">Refuser</button>
      {err && <span className="text-sm text-clay-700">{err}</span>}
    </span>
  );
}

export function DeleteExpense({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button type="button" disabled={pending} onClick={() => start(async () => { if (window.confirm("Retirer cette dépense ?")) { await deleteExpense(id); router.refresh(); } })}
      className="rounded-xl bg-clay-600 px-3 py-2 text-sm font-bold text-white">Supprimer</button>
  );
}
