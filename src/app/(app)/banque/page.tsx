import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { Stat } from "@/components/ui/stat";
import { DataTable } from "@/components/ui/data-table";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";

export const metadata = { title: "Banque & caisse" };

type Line = {
  id: string; account: "banque" | "especes"; op_date: string; label: string; debit: number; credit: number;
  category: string | null; note: string | null; no_invoice: boolean;
  supplier_id: string | null; client_id: string | null; expense_id: string | null; invoice_id: string | null;
};

/** Relevé bancaire et caisse (espèces) : la propriétaire seule. */
export default async function BankPage({ searchParams }: { searchParams: Promise<{ compte?: string; annee?: string }> }) {
  const sp = await searchParams;
  await requirePerm("finance.view");
  const account = sp.compte === "especes" ? "especes" : "banque";
  const thisYear = todayISO().slice(0, 4);
  const year = sp.annee && /^\d{4}$/.test(sp.annee) ? sp.annee : sp.annee === "tout" ? "tout" : thisYear;
  const supabase = await createClient();
  let q = supabase.from("bank_lines").select("*").eq("account", account).order("op_date", { ascending: false }).limit(3000);
  if (year !== "tout") q = q.gte("op_date", `${year}-01-01`).lte("op_date", `${year}-12-31`);
  const [{ data, error }, { data: su }, { data: cl }, { data: yearsData }] = await Promise.all([
    q,
    supabase.from("suppliers").select("id, name"),
    supabase.from("clients").select("id, name"),
    supabase.from("bank_lines").select("op_date").eq("account", account).order("op_date").limit(1),
  ]);
  const lines = (data ?? []) as Line[];
  const suppliers = new Map((su ?? []).map((s) => [s.id as string, s.name as string]));
  const clients = new Map((cl ?? []).map((c) => [c.id as string, c.name as string]));
  const first = (yearsData?.[0]?.op_date as string | undefined)?.slice(0, 4) ?? thisYear;
  const years: string[] = [];
  for (let y = Number(thisYear); y >= Number(first); y--) years.push(String(y));
  const inSum = lines.reduce((a, l) => a + Number(l.credit), 0);
  const outSum = lines.reduce((a, l) => a + Number(l.debit), 0);
  const noProof = lines.filter((l) => l.no_invoice && Number(l.debit) > 0).length;
  const base = `/banque?compte=${account}`;

  return (
    <>
      <PageHeader title="Banque & caisse" subtitle="Confidentiel : vous seule. Repris de votre outil de gestion."
        actions={<Link href="/banque/rapprochement" className={buttonClass("primary", "md")}>Rapprocher les opérations</Link>} />
      <Tabs active={account} items={[
        { key: "banque", label: "Relevé bancaire", href: `/banque?compte=banque&annee=${year}` },
        { key: "especes", label: "Espèces", href: `/banque?compte=especes&annee=${year}` },
      ]} />
      <Tabs active={year} items={[...years.map((y) => ({ key: y, label: y, href: `${base}&annee=${y}` })), { key: "tout", label: "Tout", href: `${base}&annee=tout` }]} />
      {error && <p className="mb-4 rounded-xl bg-clay-50 p-4 text-clay-700">Cette page sera prête après la mise à jour SQL « reprise de l&apos;outil Gestion ».</p>}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {account === "banque" && <Stat label="Entrées" value={formatMAD(inSum)} tone="sage" />}
        <Stat label="Sorties" value={formatMAD(outSum)} tone="clay" />
        {account === "banque" ? <Stat label="Différence" value={formatMAD(inSum - outSum)} tone={inSum - outSum >= 0 ? "sage" : "clay"} />
          : <Stat label="Sans justificatif" value={noProof} tone={noProof ? "clay" : "sage"} />}
      </div>
      <DataTable exportName={account === "banque" ? `releve-${year}` : `especes-${year}`} empty="Aucune ligne pour cette période."
        columns={[
          { key: "date", label: "Date", type: "date" },
          { key: "label", label: "Libellé", filter: "text" },
          { key: "who", label: "Fournisseur / client", filter: "select" },
          { key: "cat", label: "Catégorie", type: "badge", filter: "select" },
          ...(account === "banque" ? [{ key: "in", label: "Entrée", type: "money" as const, sum: true }] : []),
          { key: "out", label: "Sortie", type: "money", sum: true },
          { key: "proof", label: "Facture", type: "badge", filter: "select" },
          { key: "note", label: "Note", filter: "text" },
        ]}
        rows={lines.map((l) => ({
          id: l.id,
          href: l.invoice_id ? `/factures/${l.invoice_id}` : l.supplier_id ? `/fournisseurs/${l.supplier_id}` : l.client_id ? `/clients/${l.client_id}` : undefined,
          cells: {
            date: l.op_date, label: l.label,
            who: (l.supplier_id && suppliers.get(l.supplier_id)) || (l.client_id && clients.get(l.client_id)) || null,
            cat: l.category, in: Number(l.credit) || null, out: Number(l.debit) || null,
            proof: l.expense_id || l.invoice_id ? "Oui" : l.no_invoice ? "Sans facture" : "À trouver",
            note: l.note,
          },
          tones: { proof: l.expense_id || l.invoice_id ? "sage" : l.no_invoice ? "neutral" : "clay", cat: "mist" },
        }))} />
    </>
  );
}
