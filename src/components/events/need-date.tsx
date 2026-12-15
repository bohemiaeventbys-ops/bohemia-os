import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

/** Brouillon sans date : le planning, le matériel et les fiches attendent la date. */
export function NeedDate({ id, what = "cette page" }: { id: string; what?: string }) {
  return (
    <div className="mx-auto max-w-xl space-y-4 rounded-2xl bg-paper p-6 text-center shadow-card ring-1 ring-line">
      <CalendarPlus className="mx-auto h-10 w-10 text-brand-700" aria-hidden />
      <h1 className="text-xl font-bold">Date à renseigner</h1>
      <p className="text-ink-500">Cet événement est encore un brouillon sans date. Ajoutez la date pour ouvrir {what} (réservation du matériel, planning, fiches).</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href={`/evenements/${id}/modifier`} className={buttonClass("primary", "lg")}>Ajouter la date</Link>
        <Link href={`/evenements/${id}`} className={buttonClass("secondary", "lg")}>Retour à la fiche</Link>
      </div>
    </div>
  );
}
