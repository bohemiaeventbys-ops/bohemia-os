import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { DataTable } from "@/components/ui/data-table";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { signedUrls } from "@/lib/storage";
import { vatOf } from "@/lib/suppliers";

export const metadata = { title: "Factures d'achat" };

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
const STATUS: Record<string, { label: string; tone: string }> = {
  banque: { label: "Banque", tone: "sage" },
  cash: { label: "Cash", tone: "rose" },
  a_completer: { label: "À compléter avec facture", tone: "mist" },
  releve_attente: { label: "Relevé pas reçu", tone: "neutral" },
  a_verifier: { label: "À vérifier", tone: "ochre" },
};

type Row = {
  id: string; supplier_id: string | null; label: string; invoice_number: string | null; invoice_date: string | null;
  amount_mad: number; paid_mad: number; vat_rate: number | null; payment_method: string | null; paid_at: string | null;
  invoice_path: string | null; notes?: string | null; reconcile?: string | null; bank_date?: string | null; bank_label?: string | null; created_at: string;
};

/** Toutes les factures d'achat, comme un tableau Excel : filtres, totaux HT / TVA / TTC, total de l'année par fournisseur. */
export default async function PurchaseInvoicesPage({ searchParams }: { searchParams: Promise<{ annee?: string }> }) {
  const sp = await searchParams;
  await requirePerm("finance.view");
  const thisYear = todayISO().slice(0, 4);
  const year = sp.annee === "tout" ? "tout" : sp.annee && /^\d{4}$/.test(sp.annee) ? sp.annee : thisYear;
  const supabase = await createClient();
  let q = supabase.from("expenses").select("*").order("invoice_date", { ascending: false, nullsFirst: false }).limit(5000);
  if (year !== "tout") q = q.gte("invoice_date", `${year}-01-01`).lte("invoice_date", `${year}-12-31`);
  const [{ data }, { data: su }] = await Promise.all([q, supabase.from("suppliers").select("id, name")]);
  const list = (data ?? []) as Row[];
  const names = new Map(((su ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
  const urls = await signedUrls(supabase, "purchase-files", list.map((e) => e.invoice_path));

  const status = (e: Row) => e.reconcile ?? (Number(e.paid_mad) >= Number(e.amount_mad) && Number(e.amount_mad) > 0
    ? (e.payment_method && /esp|cash/i.test(e.payment_method) ? "cash" : "banque") : "a_verifier");
  const rows = list.map((e) => {
    const ttc = Number(e.amount_mad);
    const tva = vatOf(ttc, Number(e.vat_rate ?? 0));
    const d = e.invoice_date ?? e.created_at.slice(0, 10);
    const st = STATUS[status(e)] ?? STATUS.a_verifier;
    return {
      id: e.id,
      href: e.supplier_id ? `/fournisseurs/${e.supplier_id}` : undefined,
      view: e.invoice_path ? urls.get(e.invoice_path) ?? null : null,
      viewExternal: true,
      cells: {
        date: d, mois: MONTHS[Number(d.slice(5, 7)) - 1], annee: d.slice(0, 4),
        fournisseur: (e.supplier_id && names.get(e.supplier_id)) || e.label,
        numero: e.invoice_number ?? "—",
        statut: st.label,
        releve: e.bank_date ? `${e.bank_date.slice(8, 10)}/${e.bank_date.slice(5, 7)} ${e.bank_label ?? ""}`.trim() : "",
        ht: Math.round((ttc - tva) * 100) / 100, tva, ttc,
        remarque: e.notes ?? "",
      },
      tones: { statut: st.tone },
    };
  });
  const sum = (k: "ht" | "tva" | "ttc") => rows.reduce((a, r) => a + Number(r.cells[k]), 0);
  const toComplete = rows.filter((r) => r.cells.statut === STATUS.a_completer.label).length;

  const bySupplier = new Map<string, { n: number; ht: number; tva: number; ttc: number }>();
  for (const r of rows) {
    const k = String(r.cells.fournisseur);
    const v = bySupplier.get(k) ?? { n: 0, ht: 0, tva: 0, ttc: 0 };
    v.n++; v.ht += Number(r.cells.ht); v.tva += Number(r.cells.tva); v.ttc += Number(r.cells.ttc);
    bySupplier.set(k, v);
  }
  const years = Array.from({ length: Math.max(1, Number(thisYear) - 2024) }, (_, i) => String(Number(thisYear) - i));

  return (
    <>
      <PageHeader title="Factures d'achat" subtitle="Toutes les factures fournisseurs, avec le paiement trouvé sur le relevé. Filtrez comme dans Excel : les totaux suivent." />
      <div className="mb-4 flex flex-wrap gap-2">
        {[...years, "tout"].map((y) => (
          <Link key={y} href={`/factures-achat?annee=${y}`} className={`rounded-full px-4 py-2 text-base ring-1 ${y === year ? "bg-ink text-ivory ring-ink" : "bg-paper ring-line"}`}>{y === "tout" ? "Tout" : y}</Link>
        ))}
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label="Total TTC" value={formatMAD(sum("ttc"))} tone="plum" />
        <Stat label="Total HT" value={formatMAD(sum("ht"))} tone="mist" />
        <Stat label="TVA" value={formatMAD(sum("tva"))} tone="ochre" />
        <Stat label="Factures à compléter" value={toComplete} tone={toComplete ? "clay" : "sage"} />
      </div>
      <h2 className="mb-2 font-display text-xl font-semibold">Toutes les factures</h2>
      <div className="mb-8">
        <DataTable exportName={`factures-achat-${year}`} empty="Aucune facture d'achat pour cette période."
          columns={[
            { key: "date", label: "Date", type: "date" },
            { key: "mois", label: "Mois", filter: "select" },
            { key: "annee", label: "Année", filter: "select" },
            { key: "fournisseur", label: "Fournisseur", filter: "select" },
            { key: "numero", label: "N° facture", filter: "text" },
            { key: "statut", label: "Paiement", type: "badge", filter: "select" },
            { key: "releve", label: "Sur le relevé" },
            { key: "ht", label: "HT", type: "money", sum: true },
            { key: "tva", label: "TVA", type: "money", sum: true },
            { key: "ttc", label: "TTC", type: "money", sum: true },
            { key: "remarque", label: "Remarque", filter: "text" },
          ]}
          rows={rows} />
      </div>
      <h2 className="mb-2 font-display text-xl font-semibold">Total par fournisseur{year === "tout" ? "" : ` : ${year}`}</h2>
      <DataTable exportName={`fournisseurs-${year}`} empty="Rien pour cette période."
        columns={[
          { key: "fournisseur", label: "Fournisseur", filter: "text" },
          { key: "n", label: "Factures" },
          { key: "ht", label: "HT", type: "money", sum: true },
          { key: "tva", label: "TVA", type: "money", sum: true },
          { key: "ttc", label: "TTC", type: "money", sum: true },
        ]}
        rows={Array.from(bySupplier.entries()).sort((a, b) => b[1].ttc - a[1].ttc).map(([k, v]) => ({
          id: k, cells: { fournisseur: k, n: v.n, ht: Math.round(v.ht * 100) / 100, tva: Math.round(v.tva * 100) / 100, ttc: Math.round(v.ttc * 100) / 100 },
        }))} />
    </>
  );
}
