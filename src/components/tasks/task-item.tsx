import Link from "next/link";
import { Check, Play, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { formatDate, hhmm } from "@/lib/dates";
import { PRIORITY, TASK_STATUS } from "@/lib/labels";
import { isDone, isOverdue } from "@/lib/tasks";
import type { Task } from "@/lib/types";
import { changeStatus } from "@/app/(app)/taches/actions";

/** Une tâche : titre, quand, et UN gros bouton pour l'étape suivante (Commencer → J'ai terminé). */
export function TaskItem({ t, evName, compact }: { t: Task; evName: Map<string, string>; compact?: boolean }) {
  const late = isOverdue(t);
  // Un seul gros bouton, la prochaine étape évidente : Commencer → J'ai terminé (ou Envoyer pour vérification)
  const next = t.status === "en_cours"
    ? t.requires_validation ? { s: "a_verifier", l: "Envoyer pour vérification", icon: <Send className="h-4 w-4" />, v: "warning" as const } : { s: "termine", l: "J'ai terminé", icon: <Check className="h-4 w-4" />, v: "success" as const }
    : ["a_faire", "en_attente", "a_corriger", "bloque"].includes(t.status) ? { s: "en_cours", l: t.status === "a_faire" ? "Commencer" : "Reprendre", icon: <Play className="h-4 w-4" />, v: "primary" as const } : null;
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/taches/${t.id}`} className="text-[15px] font-semibold hover:underline">{t.title}</Link>
          {t.priority !== "normale" && <Badge tone={PRIORITY[t.priority].tone} dot={false}>{PRIORITY[t.priority].label}</Badge>}
          <Badge tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Badge>
        </div>
        <p className="mt-1 text-[13px] text-ink-400">
          {t.event_id && evName.get(t.event_id) ? <span className="font-medium text-rose-600">{evName.get(t.event_id)} · </span> : null}
          {t.planned_time ? `À ${hhmm(t.planned_time)} · ` : ""}
          <span className={late ? "font-semibold text-clay-700" : ""}>{t.due_date ? `Pour le ${formatDate(t.due_date)}${t.due_time ? ` ${hhmm(t.due_time)}` : ""}` : "Sans deadline"}</span>
        </p>
        {!compact && t.expected_result && <p className="mt-1.5 text-sm text-ink-500"><span className="text-ink-400">Résultat attendu :</span> {t.expected_result}</p>}
        {t.status === "a_corriger" && <p className="mt-1 text-sm font-medium text-clay-700">Correction demandée : voir les commentaires.</p>}
      </div>
      {next && !isDone(t) && (
        <ActionForm action={changeStatus}>
          <input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value={next.s} />
          <SubmitButton variant={next.v} className="w-full sm:w-auto">{next.icon}{next.l}</SubmitButton>
        </ActionForm>
      )}
    </li>
  );
}
