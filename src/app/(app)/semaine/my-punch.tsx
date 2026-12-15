import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/auth";
import { todayISO, toLocalTime } from "@/lib/dates";
import type { PunchKind } from "@/lib/types";
import { PunchButtons, UndoPunch } from "./punch-buttons";
import { getLang } from "@/lib/lang";
import { L } from "@/lib/l10n";

const KIND_LABEL: Record<PunchKind, [string, string]> = { arrivee: ["Arrivée", "الدخول"], sortie: ["Sortie", "الخروج المؤقت"], retour: ["Retour", "الرجوع"], depart: ["Départ", "المغادرة"] };

/** « Mon pointage » en haut de l'accueil : l'action qui correspond à la situation du jour + la dernière heure enregistrée. */
export async function MyPunch({ s }: { s: Session }) {
  const supabase = await createClient();
  const lang = await getLang();
  const t = L(lang);
  const kl = (k: PunchKind) => KIND_LABEL[k][lang === "ar" ? 1 : 0];
  const { data } = await supabase.from("time_punches").select("kind, punched_at, created_at, source")
    .eq("employee_id", s.employee.id).eq("work_date", todayISO()).eq("voided", false).order("punched_at");
  const punches = (data ?? []) as { kind: PunchKind; punched_at: string; created_at: string; source: string }[];
  const last = punches.at(-1) ?? null;
  const first = punches.find((p) => p.kind === "arrivee");
  // Erreur de bouton : « Annuler » pendant 5 minutes après l'appui (la base vérifie aussi).
  const undoUntil = last && last.source !== "correction" ? new Date(last.created_at).getTime() + 5 * 60_000 : 0;
  const canUndo = undoUntil > Date.now();
  const state: "avant" | "present" | "sorti" | "termine" =
    !last ? "avant" : last.kind === "depart" ? "termine" : last.kind === "sortie" ? "sorti" : "present";
  const status = state === "termine" ? t("Journée terminée", "سالا النهار") : state === "avant" ? t("Pas encore pointé", "مازال ما سجلتي") : state === "sorti" ? t("En sortie", "خارج") : t("Présent", "حاضر");
  return (
    <section aria-labelledby="mon-pointage" className="overflow-hidden rounded-3xl bg-paper shadow-card ring-1 ring-line">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 id="mon-pointage" className="flex items-center gap-2 text-lg font-bold"><span aria-hidden className="brass-rule" /> {t("Pointer", "سجّل الحضور")}</h2>
        <p className="text-sm font-semibold text-ink-500">{status}{last ? <> · {kl(last.kind)} {t("à", "مع")} <span className="num">{toLocalTime(last.punched_at)}</span></> : null}</p>
      </div>
      <div className="p-4">
        {state === "termine" ? (
          <p className="rounded-2xl bg-sage-50 px-4 py-4 text-center text-lg font-bold text-sage-700">✓ {t("Pointage du jour terminé", "سالا التسجيل ديال اليوم")}{first ? <> · <span className="num">{toLocalTime(first.punched_at)} → {toLocalTime(last!.punched_at)}</span></> : ""}</p>
        ) : (
          <PunchButtons state={state} lang={lang} />
        )}
        {canUndo && <UndoPunch until={undoUntil} lang={lang} />}
      </div>
    </section>
  );
}
