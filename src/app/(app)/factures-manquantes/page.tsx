import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requirePerm } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMAD } from "@/lib/format";
import { addMissingPurchase, addMissingSale } from "./actions";

export const metadata = { title: "Factures manquantes" };

const dateFr = (v: string | null) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "—");

/** Factures manquantes (achat + vente) : la liste à retrouver, avec envoi de la facture. Montants visibles (accord de la propriétaire, 9 déc). */
export default async function MissingInvoicesPage({ searchParams }: { searchParams: Promise<{ vue?: string; f?: string }> }) {
  const sp = await searchParams;
  await requirePerm(["finance.view", "invoices.missing"]);
  const vue = sp.vue === "ventes" ? "ventes" : "achats";
  const db = createAdminClient();
  const [{ data: exp }, { data: bl }, { data: su }, { data: cl }] = await Promise.all([
    db.from("expenses").select("id, supplier_id, label, invoice_number, invoice_date, amount_mad, bank_date, bank_label, notes")
      .eq("reconcile", "a_completer").order("invoice_date", { ascending: false, nullsFirst: false }).limit(1000),
    db.from("bank_lines").select("id, op_date, label, credit, client_id, note")
      .eq("category", "vente").gt("credit", 0).is("invoice_id", null).is("invoice_file", null).order("op_date", { ascending: false }).limit(1000),
    db.from("suppliers").select("id, name"),
    db.from("clients").select("id, name"),
  ]);
  const sName = new Map(((su ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const cName = new Map(((cl ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  type E = { id: string; supplier_id: string | null; label: string; invoice_number: string | null; invoice_date: string | null; amount_mad: number; bank_date: string | null; bank_label: string | null; notes: string | null };
  type B = { id: string; op_date: string; label: string; credit: number; client_id: string | null; note: string | null };
  const achats = ((exp ?? []) as E[]).map((e) => ({ ...e, who: (e.supplier_id && sName.get(e.supplier_id)) || e.label }));
  const ventes = ((bl ?? []) as B[]).map((b) => ({ ...b, who: (b.client_id && cName.get(b.client_id)) || b.label }));
  const names = Array.from(new Set(achats.map((a) => a.who))).sort((a, b) => a.localeCompare(b, "fr"));
  const filter = sp.f ?? "";
  const shownAchats = filter ? achats.filter((a) => a.who === filter) : achats;
  const sum = (l: { amount: number }[]) => l.reduce((t, x) => t + x.amount, 0);

  return (
    <>
      <PageHeader title="Factures manquantes" subtitle="Paiements sans facture. Retrouvez la facture, prenez-la en photo (ou PDF) et envoyez-la ici : la ligne disparaît de la liste." />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <a href="/factures-manquantes"><Stat label={`Achats sans facture (${achats.length})`} value={formatMAD(sum(achats.map((a) => ({ amount: Number(a.amount_mad) }))))} tone={vue === "achats" ? "plum" : "mist"} /></a>
        <a href="/factures-manquantes?vue=ventes"><Stat label={`Virements reçus sans facture (${ventes.length})`} value={formatMAD(sum(ventes.map((v) => ({ amount: Number(v.credit) }))))} tone={vue === "ventes" ? "plum" : "mist"} /></a>
      </div>

      {vue === "achats" && (
        <>
          <form className="mb-4 flex flex-wrap items-end gap-2" method="get">
            <label className="block text-sm text-ink-500">Fournisseur
              <select name="f" defaultValue={filter} className="field mt-1 h-11 min-w-[220px]">
                <option value="">Tous ({achats.length})</option>
                {names.map((n) => <option key={n} value={n}>{n} ({achats.filter((a) => a.who === n).length})</option>)}
              </select>
            </label>
            <button type="submit" className="h-11 rounded-xl bg-ink px-4 text-sm font-semibold text-ivory">Trier</button>
          </form>
          {shownAchats.length === 0 && <p className="card p-6 text-center text-ink-400">Plus aucune facture d&apos;achat manquante. 🎉</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            {shownAchats.map((a) => (
              <div key={a.id} className="card p-4">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-lg font-semibold">{a.who}</p>
                  <p className="text-lg font-semibold tabular-nums">{formatMAD(Number(a.amount_mad))}</p>
                </div>
                <p className="mb-3 text-sm text-ink-500">Payé le {dateFr(a.bank_date ?? a.invoice_date)}{a.bank_label ? ` · relevé : ${a.bank_label}` : ""}</p>
                <ActionForm action={addMissingPurchase} className="space-y-2">
                  <input type="hidden" name="id" value={a.id} />
                  <label className="block text-sm font-semibold">Photo ou PDF de la facture
                    <input type="file" name="file" accept="image/*,application/pdf" capture="environment" className="field mt-1 py-2" />
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input name="supplier" placeholder="Vrai nom du fournisseur (si différent)" className="field h-11" />
                    <input name="number" placeholder="N° de facture" className="field h-11" />
                  </div>
                  <SubmitButton size="lg" className="w-full">Envoyer</SubmitButton>
                </ActionForm>
              </div>
            ))}
          </div>
        </>
      )}

      {vue === "ventes" && (
        <>
          {ventes.length === 0 && <p className="card p-6 text-center text-ink-400">Tous les virements reçus ont leur facture. 🎉</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            {ventes.map((v) => (
              <div key={v.id} className="card p-4">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-lg font-semibold">{v.who}</p>
                  <p className="text-lg font-semibold tabular-nums">{formatMAD(Number(v.credit))}</p>
                </div>
                <p className="mb-3 text-sm text-ink-500">Reçu le {dateFr(v.op_date)}{v.note ? ` · ${v.note}` : ""}</p>
                <ActionForm action={addMissingSale} className="space-y-2">
                  <input type="hidden" name="id" value={v.id} />
                  <label className="block text-sm font-semibold">Facture de vente (photo ou PDF)
                    <input type="file" name="file" accept="image/*,application/pdf" className="field mt-1 py-2" />
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input name="client" placeholder="Nom du client" className="field h-11" />
                    <input name="number" placeholder="N° de facture" className="field h-11" />
                  </div>
                  <SubmitButton size="lg" className="w-full">Envoyer</SubmitButton>
                </ActionForm>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
