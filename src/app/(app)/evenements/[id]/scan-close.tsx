"use client";

import { useState, useTransition } from "react";
import { closeReturn } from "./scan-actions";

export function CloseReturnButton({ eventId }: { eventId: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <button type="button" disabled={pending} onClick={() => start(async () => { const r = await closeReturn(eventId); setMsg(r.ok ? `Retour enregistré (${r.n} ligne(s)).` : r.error ?? "Erreur"); })}
        className="h-12 w-full rounded-xl bg-sage-600 font-bold text-white disabled:opacity-60">{pending ? "…" : "Clôturer le retour (stock mis à jour)"}</button>
      {msg && <p role="status" className="text-sm font-semibold text-ink-600">{msg}</p>}
    </div>
  );
}
