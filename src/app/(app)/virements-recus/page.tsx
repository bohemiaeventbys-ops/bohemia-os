import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { ButtonLink } from "@/components/ui/button";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";

export const metadata = { title: "Virements reçus à facturer" };

type Line = { id: string; op_date: string; label: string; credit: number; invoice_id: string | null; client_id: string | null };

const r2 = (n: number) => Math.round(n * 100) / 100;
const dfr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Virements reçus des clients (relevé bancaire) : un bouton par virement pour préparer la facture de vente, TVA calculée. */
export default async function ReceivedTransfers({ searchParams }: { searchParams: Promise<{ annee?: string }> }) {
  const sp = await searchParams;
  await requirePerm("finance.view");
  const thisYear = todayISO().slice(0, 4);
  const year = sp.annee && /^\d{4}$/.test(sp.annee) ? sp.annee : thisYear;
  const supabase = await createClient();
  const { data, error } = await supabase.from("bank_lines").select("id, op_date, label, credit, invoice_id, client_id")
    .eq("account", "banque").eq("category", "vente").gt("credit", 0)
    .gte("op_date", `${year}-01-01`).lte("op_date", `${year}-12-31`).order("op_date");
  const lines = (data ?? []) as Line[];
  const ttc = lines.reduce((a, l) => a + Number(l.credit), 0);
  const todo = lines.filter((l) => !l.invoice_id);
  const years = [thisYear, String(Number(thisYear) - 1)];

  return (
    <>
      <PageHeader title="Virements reçus à facturer" subtitle="Les virements reçus des clients (sans les virements de votre compte personnel). Un bouton par virement : la facture de vente s'ouvre déjà remplie, il reste à choisir le client." />
      <div className="mb-4 flex flex-wrap gap-2">
        {years.map((y) => <Link key={y} href={`/virements-recus?annee=${y}`} className={`rounded-full px-4 py-2 text-base ring-1 ${y === year ? "bg-ink text-ivory ring-ink" : "bg-paper ring-line"}`}>{y}</Link>)}
      </div>
      {error && <p className="mb-4 rounded-xl bg-clay-50 p-4 text-clay-700">Cette page sera prête après la mise à jour de la base.</p>}
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label="Total reçu (TTC)" value={formatMAD(ttc)} tone="plum" />
        <Stat label="HT" value={formatMAD(r2(ttc / 1.2))} tone="mist" />
        <Stat label="TVA 20 %" value={formatMAD(r2(ttc - ttc / 1.2))} tone="ochre" />
        <Stat label="Factures à faire" value={todo.length} tone={todo.length ? "clay" : "sage"} />
      </div>
      <ul className="space-y-2">
        {lines.length === 0 && <li className="rounded-2xl bg-paper p-6 text-center text-ink-400 ring-1 ring-line">Aucun virement reçu pour {year}.</li>}
        {lines.map((l, i) => {
          const amount = Number(l.credit); const ht = r2(amount / 1.2);
          const href = `/factures/nouvelle?virement=${l.id}${l.client_id ? `&client=${l.client_id}` : ""}&ht=${ht}&date=${l.op_date}&objet=${encodeURIComponent("Prestation événementielle")}&note=${encodeURIComponent(`Virement reçu le ${dfr(l.op_date)} : ${l.label}`)}`;
          return (
            <li key={l.id} className={`flex flex-wrap items-center gap-3 rounded-2xl p-4 ring-1 ring-line ${i % 2 ? "bg-sand-50" : "bg-paper"}`}>
              <div className="min-w-[7rem] font-semibold">{dfr(l.op_date)}</div>
              <div className="min-w-[12rem] flex-1">{l.label}{l.client_id && <Link href={`/clients/${l.client_id}`} className="ml-2 text-sm text-rose-700 hover:underline">fiche client</Link>}</div>
              <div className="text-right tabular-nums">
                <div className="text-lg font-bold">{formatMAD(amount)}</div>
                <div className="text-xs text-ink-500">HT {formatMAD(ht)} · TVA {formatMAD(r2(amount - ht))}</div>
              </div>
              {l.invoice_id
                ? <ButtonLink href={`/factures/${l.invoice_id}`} variant="secondary">✅ Facture faite</ButtonLink>
                : <ButtonLink href={href}>Créer la facture</ButtonLink>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
