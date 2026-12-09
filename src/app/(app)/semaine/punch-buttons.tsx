"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PunchKind } from "@/lib/types";
import { requestOfficeWifi, selfPunch, selfUndo } from "../pointage/self-actions";

const MOTIFS: [string, string][] = [["pause", "Pause"], ["achat", "Achat"], ["deplacement", "Déplacement"], ["visite_client", "Visite client"], ["autre", "Autre"]];

export function PunchButtons({ state }: { state: "avant" | "present" | "sorti" }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [out, setOut] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<string | null>(null);
  const askWifi = () => start(async () => {
    const r = await requestOfficeWifi();
    setWifiMsg(!r.ok ? r.error ?? "Erreur" : r.already ? "Ce wifi est déjà enregistré : réessayez de pointer." : "📨 Demande envoyée à la direction. Dès qu'elle accepte, vous pourrez pointer.");
  });
  const router = useRouter();
  const go = (kind: PunchKind, motif?: string) => start(async () => {
    setErr(null);
    const r = await selfPunch(kind, motif);
    if (!r.ok) { setErr(r.error ?? "Erreur"); return; }
    setOut(false);
    router.refresh();
  });
  const big = "flex min-h-16 w-full items-center justify-center rounded-2xl bg-white text-xl font-bold text-ink shadow-card disabled:opacity-60";
  return (
    <div className="space-y-2">
      {state === "avant" && <button type="button" disabled={pending} onClick={() => go("arrivee")} className={big}>{pending ? "Enregistrement…" : "👋 Pointer mon arrivée"}</button>}
      {state === "sorti" && <button type="button" disabled={pending} onClick={() => go("retour")} className={big}>{pending ? "Enregistrement…" : "↩️ Pointer mon retour"}</button>}
      {state === "present" && (
        <>
          <button type="button" disabled={pending} onClick={() => go("depart")} className={big}>{pending ? "Enregistrement…" : "🏠 Pointer mon départ"}</button>
          {!out ? (
            <button type="button" onClick={() => setOut(true)} className="w-full rounded-xl py-2 text-sm font-semibold underline">Je sors un moment (pause, course…)</button>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {MOTIFS.map(([k, l]) => <button key={k} type="button" disabled={pending} onClick={() => go("sortie", k)} className="min-h-12 rounded-xl bg-white/20 px-1 text-sm font-bold">{l}</button>)}
            </div>
          )}
        </>
      )}
      {err && <p className="rounded-xl bg-white px-3 py-2 text-center text-sm font-bold text-clay-700" role="alert">{err}</p>}
      {err && /wifi/i.test(err) && !wifiMsg && (
        <button type="button" disabled={pending} onClick={askWifi} className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-white/90 px-3 text-base font-bold text-mist-700 shadow-card disabled:opacity-60">
          📶 Je suis au bureau : demander l&apos;ajout de ce wifi
        </button>
      )}
      {wifiMsg && <p className="rounded-xl bg-white px-3 py-2 text-center text-sm font-bold text-sage-700" role="status">{wifiMsg}</p>}
    </div>
  );
}

/** Petit bouton « Annuler » visible 5 minutes après un pointage (erreur de bouton). */
export function UndoPunch({ until }: { until: number }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const router = useRouter();
  useEffect(() => {
    const t = setTimeout(() => setGone(true), Math.max(0, until - Date.now()));
    return () => clearTimeout(t);
  }, [until]);
  if (gone) return null;
  const go = () => start(async () => {
    setErr(null);
    const r = await selfUndo();
    if (!r.ok) { setErr(r.error ?? "Erreur"); return; }
    router.refresh();
  });
  return (
    <div className="mt-2 space-y-1">
      <button type="button" disabled={pending} onClick={go}
        className="flex min-h-12 w-full items-center justify-center rounded-xl bg-white/25 px-3 text-base font-bold disabled:opacity-60">
        {pending ? "Annulation…" : "↩️ Je me suis trompé : annuler"}
      </button>
      {err && <p className="rounded-xl bg-white px-3 py-2 text-center text-sm font-bold text-clay-700" role="alert">{err}</p>}
    </div>
  );
}
