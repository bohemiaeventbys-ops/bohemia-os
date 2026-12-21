"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PunchKind } from "@/lib/types";
import { buttonClass } from "@/components/ui/button";
import { L } from "@/lib/l10n";
import type { Lang } from "@/lib/i18n";
import { requestOfficeWifi, selfPunch, selfUndo } from "../pointage/self-actions";

const MOTIFS: [string, string, string][] = [["pause", "Pause", "استراحة"], ["achat", "Achat", "شراء"], ["deplacement", "Déplacement", "تنقل"], ["visite_client", "Visite client", "زيارة زبون"], ["autre", "Autre", "آخر"]];

export function PunchButtons({ state, lang = "fr" }: { state: "avant" | "present" | "sorti"; lang?: Lang }) {
  const t = L(lang);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [out, setOut] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const askWifi = () => start(async () => {
    const r = await requestOfficeWifi();
    setWifiMsg(!r.ok ? r.error ?? "Erreur" : r.already || r.accepted ? "✓ Wifi du bureau reconnu : réessayez de pointer." : "📨 Demande envoyée. Dès qu'un 2e collègue au bureau appuie aussi, le wifi est ajouté tout seul.");
  });
  const router = useRouter();
  const go = (kind: PunchKind, motif?: string) => start(async () => {
    setErr(null);
    const r = await selfPunch(kind, motif);
    if (!r.ok) { setErr(r.error ?? "Erreur"); return; }
    setOut(false);
    const at = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" }).format(new Date());
    setDone(lang === "ar" ? `✓ تسجل ${kind === "arrivee" ? "الدخول" : kind === "depart" ? "المغادرة" : kind === "sortie" ? "الخروج" : "الرجوع"} مع ${at}` : `✓ ${kind === "arrivee" ? "Arrivée" : kind === "depart" ? "Départ" : kind === "sortie" ? "Sortie" : "Retour"} enregistré${kind === "arrivee" || kind === "sortie" ? "e" : ""} à ${at}`);
    router.refresh();
  });
  // L'action principale de l'accueil employé : grand bouton terracotta
  const big = buttonClass("primary", "lg", "min-h-16 w-full rounded-2xl text-xl font-bold");
  return (
    <div className="space-y-2">
      {state === "avant" && <button type="button" disabled={pending} onClick={() => go("arrivee")} className={big}>{pending ? t("Enregistrement…", "كيتسجل…") : t("👋 Pointer mon arrivée", "👋 سجّل الدخول ديالي")}</button>}
      {state === "sorti" && <button type="button" disabled={pending} onClick={() => go("retour")} className={big}>{pending ? t("Enregistrement…", "كيتسجل…") : t("↩️ Pointer mon retour", "↩️ سجّل الرجوع ديالي")}</button>}
      {state === "present" && (
        <>
          <button type="button" disabled={pending} onClick={() => go("depart")} className={big}>{pending ? t("Enregistrement…", "كيتسجل…") : t("🏠 Pointer mon départ", "🏠 سجّل المغادرة ديالي")}</button>
          {!out ? (
            <button type="button" onClick={() => setOut(true)} className="min-h-tap w-full rounded-xl text-sm font-semibold text-ink-600 underline">{t("Je sors un moment (pause, course…)", "غادي نخرج شوية (استراحة، شراء…)")}</button>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {MOTIFS.map(([k, l, a]) => <button key={k} type="button" disabled={pending} onClick={() => go("sortie", k)} className="min-h-12 rounded-xl bg-sand-100 px-1 text-sm font-bold text-ink ring-1 ring-line">{lang === "ar" ? a : l}</button>)}
            </div>
          )}
        </>
      )}
      {done && !err && <p className="rounded-xl bg-sage-50 px-3 py-2 text-center text-base font-bold text-sage-700 ring-1 ring-sage-200" role="status">{done}</p>}
      {err && <p className="rounded-xl bg-clay-50 px-3 py-2 text-center text-sm font-bold text-clay-700 ring-1 ring-clay-200" role="alert">{err}</p>}
      {err && /wifi/i.test(err) && !/collègue/.test(err) && !wifiMsg && (
        <button type="button" disabled={pending} onClick={askWifi} className={buttonClass("secondary", "lg", "w-full")}>
          📶 Je suis au bureau : demander l&apos;ajout de ce wifi
        </button>
      )}
      {wifiMsg && <p className="rounded-xl bg-sage-50 px-3 py-2 text-center text-sm font-bold text-sage-700" role="status">{wifiMsg}</p>}
    </div>
  );
}

/** Petit bouton « Annuler » visible 5 minutes après un pointage (erreur de bouton). */
export function UndoPunch({ until, lang = "fr" }: { until: number; lang?: Lang }) {
  const t = L(lang);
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
        className="flex min-h-12 w-full items-center justify-center rounded-xl bg-clay-50 px-3 text-base font-bold text-clay-700 ring-1 ring-clay-200 disabled:opacity-60">
        {pending ? t("Annulation…", "كيتلغى…") : t("↩️ Je me suis trompé : annuler", "↩️ غلطت: لغي")}
      </button>
      {err && <p className="rounded-xl bg-clay-50 px-3 py-2 text-center text-sm font-bold text-clay-700" role="alert">{err}</p>}
    </div>
  );
}
