import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { Empty } from "@/components/ui/empty";
import { PrintButton } from "@/components/print-button";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { buildSupplierSheets } from "@/lib/supplier-sheets";
import { formatDate } from "@/lib/dates";
import type { EventRow } from "@/lib/types";
import { SheetActions } from "./sheet-actions";

export const metadata = { title: "Fiches prestataires" };

/** Une fiche par prestataire (cake design, Mouna…), faite toute seule à partir de l'événement. Sans prix. */
export default async function SupplierSheetsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  await requireSession();
  const { id } = await params;
  const { k } = await searchParams;
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle<EventRow>();
  if (!e) notFound();
  const { sheets, photos } = await buildSupplierSheets(supabase, e);
  const list = k ? sheets.filter((s) => s.key === k || s.key === `sup-${k}`) : sheets;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <style>{`@media print { html[data-print-only] [data-sheet]:not(.print-me) { display: none !important; } [data-sheet] { break-after: page; } }`}</style>
      <div className="print:hidden">
        <PageHeader eyebrow={<Link href={`/evenements/${id}#prestataires`} className="hover:underline">{e.name}</Link>} title="Fiches prestataires"
          subtitle="Faites toutes seules à partir de l'événement (formule, prestations, enfant, thème, inspiration). Sans aucun prix."
          actions={sheets.length > 1 ? <PrintButton label="Tout en PDF" /> : undefined} />
        {(!e.child_name || !e.theme) && e.event_type === "anniversaire" && (
          <p className="mt-3 rounded-xl bg-clay-50 px-4 py-3 text-sm font-semibold text-clay-700">Il manque {[!e.child_name && "le prénom de l'enfant", !e.theme && "le thème"].filter(Boolean).join(" et ")} : <Link href={`/evenements/${id}/modifier`} className="underline">compléter l&apos;événement</Link>.</p>
        )}
        {k && sheets.length > 1 && <Link href={`/evenements/${id}/fiches`} className="link mt-2 inline-block text-sm">Voir toutes les fiches ({sheets.length})</Link>}
      </div>
      {list.length === 0 ? <Empty title="Aucun prestataire pour cet événement.">Ajoutez une formule ou un prestataire sur l&apos;événement.</Empty> : list.map((sh) => (
        <section key={sh.key} id={`sheet-${sh.key}`} data-sheet className="space-y-4 rounded-2xl bg-paper p-5 shadow-card ring-2 ring-rose-200 print:shadow-none print:ring-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-rose-200 pb-3">
            <h2 className="text-2xl font-bold text-rose-700">Fiche {sh.supplier}</h2>
            <p className="text-sm text-ink-500">Bohemia Events · {formatDate(e.event_date)}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              ["🎂 Enfant", e.child_name ? `${e.child_name}${e.child_age ? `, ${e.child_age} ans` : ""}` : e.child_age ? `${e.child_age} ans` : "—"],
              ["🎨 Thème", e.theme || "—"],
              ["🚚 Livraison", sh.delivery],
              ["📍 Lieu", e.address || "—"],
              ["👧 Invités", e.kids ? `${e.kids} enfants` : e.guests ? `${e.guests} personnes` : "—"],
              ["📞 Sur place", [e.site_contact_name, e.site_contact_phone].filter(Boolean).join(" ") || "—"],
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-rose-50 px-3 py-2 ring-1 ring-rose-100"><p className="text-xs font-bold text-rose-700">{l}</p><p className="font-semibold">{v}</p></div>
            ))}
          </div>
          <div>
            <p className="mb-1 text-sm font-bold text-ink-600">À préparer</p>
            <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
              {sh.items.map((it, i) => <li key={i} className="px-3 py-2 font-semibold">{it.label}{it.note && <span className="block text-sm font-normal text-ink-600">{it.note}</span>}</li>)}
            </ul>
          </div>
          {sh.notes.length > 0 && <p className="whitespace-pre-line rounded-xl bg-sand-50 px-3 py-2 text-sm">{sh.notes.join("\n")}</p>}
          {photos.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-bold text-ink-600">Inspiration</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photos.slice(0, 4).map((u) => <img key={u} src={u} alt="" className="aspect-square w-full rounded-xl object-cover ring-1 ring-line" />)}
              </div>
            </div>
          )}
          <SheetActions sheetKey={sh.key} text={sh.text} wa={sh.wa} photos={photos} />
        </section>
      ))}
    </div>
  );
}
