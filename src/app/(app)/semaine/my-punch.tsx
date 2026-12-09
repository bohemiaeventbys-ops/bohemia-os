import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/auth";
import { todayISO, toLocalTime } from "@/lib/dates";
import type { PunchKind } from "@/lib/types";
import { PunchButtons, UndoPunch } from "./punch-buttons";

const KIND_LABEL: Record<PunchKind, string> = { arrivee: "Arrivée", sortie: "Sortie", retour: "Retour", depart: "Départ" };

/** « Mon pointage » en haut de l'accueil : l'action qui correspond à la situation du jour + la dernière heure enregistrée. */
export async function MyPunch({ s }: { s: Session }) {
  const supabase = await createClient();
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
  const tone = state === "termine" ? "bg-sage-600" : state === "avant" ? "bg-teal-600" : state === "sorti" ? "bg-plum-600" : "bg-rose-600";
  return (
    <section className={`overflow-hidden rounded-3xl text-white shadow-card ${tone}`}>
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h2 className="text-lg font-bold">⏱️ Mon pointage</h2>
        {last && <p className="text-sm font-semibold opacity-95">Dernier : {KIND_LABEL[last.kind]} à {toLocalTime(last.punched_at)}</p>}
      </div>
      <div className="p-4 pt-3">
        {state === "termine" ? (
          <p className="rounded-2xl bg-white/20 px-4 py-4 text-center text-lg font-bold">✓ Pointage du jour terminé{first ? ` · ${toLocalTime(first.punched_at)} → ${toLocalTime(last!.punched_at)}` : ""}</p>
        ) : (
          <PunchButtons state={state} />
        )}
        {canUndo && <UndoPunch until={undoUntil} />}
        {!last && <p className="mt-2 text-center text-sm opacity-90">Aucun pointage aujourd&apos;hui.</p>}
      </div>
    </section>
  );
}
