import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { DataTable } from "@/components/ui/data-table";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { INVOICE_KIND, type Client, type Invoice } from "@/lib/clients";
import { vatOf, type Expense, type Supplier } from "@/lib/suppliers";

export const metadata = { title: "TVA" };

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Période : mois (2026-11), trimestre (2026-T4) ou année (2026). */
function range(p: string) {
  const y = Number(p.slice(0, 4));
  if (/^\d{4}-\d{2}$/.test(p)) {
    const m = Number(p.slice(5, 7));
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return { from: `${p}-01`, to: end, label: `${MONTHS[m - 1]} ${y}` };
  }
  if (/^\d{4}-T[1-4]$/.test(p)) {
    const q = Number(p.slice(6));
    const m1 = (q - 1) * 3 + 1;
    return { from: `${y}-${String(m1).padStart(2, "0")}-01`, to: new Date(Date.UTC(y, m1 + 2, 0)).toISOString().slice(0, 10), label: `${q}e trimestre ${y}` };
  }
  return { from: `${y}-01-01`, to: `${y}-12-31`, label: `année ${y}` };
}

export default async function VatPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  const sp = await searchParams;
  await requirePerm("finance.view");
  const today = todayISO();
  const p = sp.periode && /^\d{4}(-\d{2}|-T[1-4])?$/.test(sp.periode) ? sp.periode : today.slice(0, 4);
  const { from, to, label } = range(p);
  const supabase = await createClient();
  const y = Number(p.slice(0, 4));
  const [{ data: inv }, { data: exp }, { data: cl }, { data: su }, { data: yInv }, { data: yExp }] = await Promise.all([
    supabase.from("invoices").select("*").neq("status", "annulee").gte("issue_date", from).lte("issue_date", to).order("issue_date").order("number"),
    supabase.from("expenses").select("*").gte("invoice_date", from).lte("invoice_date", to).order("invoice_date"),
    supabase.from("clients").select("id, name"),
    supabase.from("suppliers").select("id, name"),
    supabase.from("invoices").select("issue_date, vat_mad").neq("status", "annulee").gte("issue_date", `${y}-01-01`).lte("issue_date", `${y}-12-31`),
    supabase.from("expenses").select("invoice_date, amount_mad, vat_rate").gte("invoice_date", `${y}-01-01`).lte("invoice_date", `${y}-12-31`),
  ]);
  // Récap déclaration : 12 mois + 4 trimestres + année
  const byMonth = Array.from({ length: 12 }, () => ({ paid: 0, got: 0 }));
  for (const i of (yInv ?? []) as { issue_date: string; vat_mad: number }[]) byMonth[Number(i.issue_date.slice(5, 7)) - 1].got += Number(i.vat_mad);
  for (const e of (yExp ?? []) as { invoice_date: string; amount_mad: number; vat_rate: number | null }[]) byMonth[Number(e.invoice_date.slice(5, 7)) - 1].paid += vatOf(Number(e.amount_mad), Number(e.vat_rate ?? 0));
  const recapRow = (id: string, label: string, paid: number, got: number) => {
    const d = got - paid;
    return { id, cells: { periode: label, paid, got, result: d > 0 ? "À payer" : d < 0 ? "À récupérer (crédit)" : "—", amount: Math.abs(d) }, tones: { result: d > 0 ? "clay" : d < 0 ? "sage" : "neutral" } };
  };
  const sumOf = (a: number, b: number) => byMonth.slice(a, b).reduce((t, m) => ({ paid: t.paid + m.paid, got: t.got + m.got }), { paid: 0, got: 0 });
  const recapMonths = byMonth.map((m, k) => recapRow(`m${k}`, `${MONTHS[k]} ${y}`, m.paid, m.got));
  const recapQuarters = [0, 1, 2, 3].map((q) => { const t = sumOf(q * 3, q * 3 + 3); return recapRow(`q${q}`, `${q + 1}e trimestre ${y}`, t.paid, t.got); });
  const yearT = sumOf(0, 12);
  const invoices = (inv ?? []) as Invoice[];
  const expenses = (exp ?? []) as Expense[];
  const clients = new Map(((cl ?? []) as Pick<Client, "id" | "name">[]).map((c) => [c.id, c.name]));
  const suppliers = new Map(((su ?? []) as Pick<Supplier, "id" | "name">[]).map((c) => [c.id, c.name]));
  const collected = invoices.reduce((a, i) => a + Number(i.vat_mad), 0);
  const deductible = expenses.reduce((a, e) => a + vatOf(Number(e.amount_mad), Number(e.vat_rate ?? 0)), 0);
  const m = today.slice(0, 7);
  const periods = [
    ...Array.from({ length: 6 }, (_, k) => { const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 - k, 1)); const v = d.toISOString().slice(0, 7); return { v, l: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }; }),
    ...[1, 2, 3, 4].map((q) => ({ v: `${y}-T${q}`, l: `T${q} ${y}` })),
    { v: String(y), l: `Année ${y}` },
  ];

  return (
    <>
      <PageHeader title="TVA" subtitle={`TVA collectée sur nos factures et TVA payée aux fournisseurs : ${label}. À vérifier avec le comptable.`} />
      <div className="mb-4 flex flex-wrap gap-2">
        {periods.map((x) => <Link key={x.v} href={`/tva?periode=${x.v}`} className={`rounded-full px-3.5 py-1.5 text-sm ring-1 ${x.v === p ? "bg-ink text-ivory ring-ink" : "bg-paper ring-line"}`}>{x.l}</Link>)}
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="TVA collectée (ventes)" value={formatMAD(collected)} tone="mist" />
        <Stat label="TVA payée (achats)" value={formatMAD(deductible)} tone="ochre" />
        <Stat label={collected - deductible >= 0 ? "TVA à reverser (estimation)" : "TVA à récupérer (crédit, estimation)"} value={formatMAD(Math.abs(collected - deductible))} tone={collected - deductible > 0 ? "clay" : "sage"} />
      </div>
      <h2 className="mb-1 font-display text-xl font-semibold">Pour la déclaration : mois par mois</h2>
      <p className="mb-2 text-sm text-ink-500">TVA payée = sur vos factures d&apos;achat. TVA collectée = sur vos factures de vente. Si vous avez payé plus que collecté, vous récupérez la différence (crédit).</p>
      <div className="mb-3 grid gap-3 sm:grid-cols-3">
        <Stat label={`TVA payée depuis le 1er janvier ${y}`} value={formatMAD(yearT.paid)} tone="ochre" />
        <Stat label={`TVA collectée depuis le 1er janvier ${y}`} value={formatMAD(yearT.got)} tone="mist" />
        <Stat label={yearT.got - yearT.paid > 0 ? "Total à payer (année)" : "Total à récupérer (année)"} value={formatMAD(Math.abs(yearT.got - yearT.paid))} tone={yearT.got - yearT.paid > 0 ? "clay" : "sage"} />
      </div>
      <div className="mb-4">
        <DataTable exportName={`tva-mois-${y}`}
          columns={[
            { key: "periode", label: "Mois" }, { key: "paid", label: "TVA payée (achats)", type: "money" },
            { key: "got", label: "TVA collectée (ventes)", type: "money" },
            { key: "result", label: "Résultat", type: "badge" }, { key: "amount", label: "Montant", type: "money" },
          ]}
          rows={[...recapMonths.map((r) => ({ ...r, href: `/tva?periode=${y}-${String(Number(r.id.slice(1)) + 1).padStart(2, "0")}` })), { ...recapRow("total", `TOTAL depuis le 1er janvier ${y}`, 0, 0), cells: { ...recapRow("total", "", yearT.paid, yearT.got).cells, periode: `TOTAL depuis le 1er janvier ${y}` }, tones: recapRow("total", "", yearT.paid, yearT.got).tones }]} />
      </div>
      <h2 className="mb-2 font-display text-xl font-semibold">Par trimestre</h2>
      <div className="mb-8">
        <DataTable exportName={`tva-trimestres-${y}`}
          columns={[
            { key: "periode", label: "Trimestre" }, { key: "paid", label: "TVA payée (achats)", type: "money" },
            { key: "got", label: "TVA collectée (ventes)", type: "money" },
            { key: "result", label: "Résultat", type: "badge" }, { key: "amount", label: "Montant", type: "money" },
          ]}
          rows={[...recapQuarters.map((r) => ({ ...r, href: `/tva?periode=${y}-T${Number(r.id.slice(1)) + 1}` })), recapRow("y", `Année ${y}`, yearT.paid, yearT.got)]} />
      </div>
      <h2 className="mb-2 font-display text-xl font-semibold">Factures de vente</h2>
      <div className="mb-8">
        <DataTable exportName={`ventes-${p}`} empty="Aucune facture sur la période."
          columns={[
            { key: "date", label: "Date", type: "date" }, { key: "number", label: "N° facture", filter: "text" },
            { key: "client", label: "Client", filter: "select" }, { key: "kind", label: "Type", filter: "select" },
            { key: "ht", label: "HT", type: "money", sum: true }, { key: "tva", label: "TVA", type: "money", sum: true }, { key: "ttc", label: "TTC", type: "money", sum: true },
          ]}
          rows={invoices.map((i) => ({ id: i.id, href: `/factures/${i.id}`, view: `/factures/${i.id}`,
            cells: { date: i.issue_date, number: i.number, client: i.client_id ? clients.get(i.client_id) : null, kind: INVOICE_KIND[i.kind], ht: Number(i.subtotal_mad), tva: Number(i.vat_mad), ttc: Number(i.total_mad) } }))} />
      </div>
      <h2 className="mb-2 font-display text-xl font-semibold">Factures d&apos;achat</h2>
      <DataTable exportName={`achats-${p}`} empty="Aucune facture fournisseur datée sur la période (saisissez-les sur la fiche du fournisseur)."
        columns={[
          { key: "date", label: "Date", type: "date" }, { key: "number", label: "N° facture", filter: "text" },
          { key: "supplier", label: "Fournisseur", filter: "select" }, { key: "label", label: "Objet", filter: "text" },
          { key: "ht", label: "HT", type: "money", sum: true }, { key: "tva", label: "TVA", type: "money", sum: true }, { key: "ttc", label: "TTC", type: "money", sum: true },
        ]}
        rows={expenses.map((e) => { const ttc = Number(e.amount_mad), tva = vatOf(ttc, Number(e.vat_rate ?? 0)); return { id: e.id, href: e.supplier_id ? `/fournisseurs/${e.supplier_id}` : undefined,
          cells: { date: e.invoice_date, number: e.invoice_number, supplier: e.supplier_id ? suppliers.get(e.supplier_id) : null, label: e.label, ht: ttc - tva, tva, ttc } }; })} />
    </>
  );
}
