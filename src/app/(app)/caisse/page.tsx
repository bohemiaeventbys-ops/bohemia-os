import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { PrintButton } from "@/components/print-button";
import { addCashLine, attachCashProof, deleteCashLine } from "./actions";

export const metadata = { title: "Caisse" };
export const dynamic = "force-dynamic";

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
const shift = (ym: string, d: number) => { const [y, m] = ym.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + d, 1)); return t.toISOString().slice(0, 7); };
const lastDay = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0)).toISOString().slice(0, 10);

/** Caisse espèces par mois : Date, Libellé, Crédit, Débit, Solde + bons. Propriétaire seule. */
export default async function CashPage({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  await requirePerm("finance.view");
  const sp = await searchParams;
  const today = todayISO();
  const ym = sp.mois && /^\d{4}-\d{2}$/.test(sp.mois) ? sp.mois : today.slice(0, 7);
  const from = `${ym}-01`, to = lastDay(ym);
  const supabase = await createClient();
  const [{ data: before }, { data: rows }] = await Promise.all([
    supabase.from("bank_lines").select("credit, debit").eq("account", "especes").lt("op_date", from).limit(10000),
    supabase.from("bank_lines").select("id, op_date, label, credit, debit, attachment_path, note, created_at").eq("account", "especes")
      .gte("op_date", from).lte("op_date", to).order("op_date").order("created_at"),
  ]);
  const opening = (before ?? []).reduce((a, l) => a + Number(l.credit) - Number(l.debit), 0);
  const paths = (rows ?? []).map((r) => r.attachment_path as string | null).filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: s } = await createAdminClient().storage.from("cash-docs").createSignedUrls(paths, 3600, { download: false });
    for (const x of s ?? []) if (x.path && x.signedUrl) urls.set(x.path, x.signedUrl);
  }
  let bal = opening;
  const lines = (rows ?? []).map((r) => { bal += Number(r.credit) - Number(r.debit); return { ...r, solde: bal }; });
  const inSum = lines.reduce((a, l) => a + Number(l.credit), 0);
  const outSum = lines.reduce((a, l) => a + Number(l.debit), 0);
  const title = `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;

  return (
    <>
      <PageHeader title="💵 Caisse" subtitle="Espèces : entrées et sorties sans facture, avec les bons. Visible par vous seule." />

      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        <Link href={`/caisse?mois=${shift(ym, -1)}`} className="rounded-xl bg-paper px-4 py-3 font-bold ring-2 ring-line">← Mois d&apos;avant</Link>
        <p className="text-xl font-bold">{title}</p>
        <Link href={`/caisse?mois=${shift(ym, 1)}`} className="rounded-xl bg-paper px-4 py-3 font-bold ring-2 ring-line">Mois d&apos;après →</Link>
      </div>
      <p className="mb-4 hidden text-xl font-bold print:block">Caisse espèces · {title}</p>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Solde début du mois" value={formatMAD(opening)} tone="bg-mist-100 text-mist-800" />
        <Tile label="Crédit (entrées)" value={formatMAD(inSum)} tone="bg-sage-100 text-sage-800" />
        <Tile label="Débit (sorties)" value={formatMAD(outSum)} tone="bg-rose-100 text-rose-800" />
        <Tile label="Solde fin du mois" value={formatMAD(opening + inSum - outSum)} tone="bg-teal-100 text-teal-800" />
      </div>

      <Card className="mb-5 print:hidden">
        <ActionForm action={addCashLine} resetOnSuccess className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
          <label className="text-sm font-bold">Date<input type="date" name="op_date" required defaultValue={ym === today.slice(0, 7) ? today : from} className="field mt-1 h-12 w-full" /></label>
          <label className="text-sm font-bold lg:col-span-2">Libellé<input name="label" required placeholder="Ex. Taxi livraison, achat colle…" className="field mt-1 h-12 w-full" /></label>
          <label className="text-sm font-bold">Montant (DH)<input name="amount" inputMode="decimal" required className="field mt-1 h-12 w-full text-lg font-bold" /></label>
          <fieldset className="text-sm font-bold">
            <legend>Type</legend>
            <div className="mt-1 grid grid-cols-2 gap-1">
              <label className="flex h-12 cursor-pointer items-center justify-center rounded-xl border-2 border-line has-[:checked]:border-rose-500 has-[:checked]:bg-rose-50"><input type="radio" name="kind" value="sortie" defaultChecked className="sr-only" />Sortie</label>
              <label className="flex h-12 cursor-pointer items-center justify-center rounded-xl border-2 border-line has-[:checked]:border-sage-600 has-[:checked]:bg-sage-50"><input type="radio" name="kind" value="entree" className="sr-only" />Entrée</label>
            </div>
          </fieldset>
          <label className="text-sm font-bold">📎 Bon (photo / PDF)<input type="file" name="file" accept="image/*,application/pdf" className="mt-1 block w-full text-sm" /></label>
          <div className="lg:col-span-6"><SubmitButton size="lg" className="w-full sm:w-auto">+ Ajouter</SubmitButton></div>
        </ActionForm>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Date</th><th>Libellé</th><th className="text-right">Crédit</th><th className="text-right">Débit</th><th className="text-right">Solde</th><th>Bon</th><th className="print:hidden" /></tr></thead>
            <tbody>
              <tr className="bg-mist-50"><td colSpan={4} className="font-bold">Solde au 1er {MONTHS[Number(ym.slice(5)) - 1].toLowerCase()}</td><td className="text-right font-bold">{formatMAD(opening)}</td><td colSpan={2} /></tr>
              {lines.map((l) => {
                const u = l.attachment_path ? urls.get(l.attachment_path as string) : undefined;
                return (
                  <tr key={l.id as string}>
                    <td className="whitespace-nowrap">{formatDate(l.op_date as string)}</td>
                    <td>{l.label as string}</td>
                    <td className="text-right font-bold text-sage-700">{Number(l.credit) ? formatMAD(Number(l.credit)) : ""}</td>
                    <td className="text-right font-bold text-rose-700">{Number(l.debit) ? formatMAD(Number(l.debit)) : ""}</td>
                    <td className={`text-right font-bold ${l.solde < 0 ? "text-clay-700" : ""}`}>{formatMAD(l.solde)}</td>
                    <td>
                      {u ? <a href={u} target="_blank" rel="noreferrer" className="rounded-lg bg-plum-100 px-2 py-1 text-sm font-bold text-plum-700">📎 Voir</a> : (
                        <ActionForm action={attachCashProof} className="flex items-center gap-1 print:hidden">
                          <input type="hidden" name="id" value={l.id as string} />
                          <input type="file" name="file" accept="image/*,application/pdf" required className="w-40 text-xs" />
                          <SubmitButton size="sm" variant="secondary">OK</SubmitButton>
                        </ActionForm>
                      )}
                    </td>
                    <td className="print:hidden">
                      <ActionForm action={deleteCashLine}><input type="hidden" name="id" value={l.id as string} /><SubmitButton size="sm" variant="danger">Supprimer</SubmitButton></ActionForm>
                    </td>
                  </tr>
                );
              })}
              {!lines.length && <tr><td colSpan={7} className="py-6 text-center text-ink-400">Aucune ligne ce mois-ci.</td></tr>}
              <tr className="bg-teal-50 font-bold"><td colSpan={2}>Total du mois</td><td className="text-right">{formatMAD(inSum)}</td><td className="text-right">{formatMAD(outSum)}</td><td className="text-right">{formatMAD(opening + inSum - outSum)}</td><td colSpan={2} /></tr>
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-4"><PrintButton label="Imprimer / PDF du mois" /></p>
    </>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone: string }) {
  return <div className={`rounded-2xl p-4 ${tone}`}><p className="text-xs font-bold uppercase tracking-wide opacity-80">{label}</p><p className="mt-1 text-2xl font-bold">{value}</p></div>;
}
