import Link from "next/link";
import { Lock, Receipt, Wallet } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { formatMAD } from "@/lib/format";

/**
 * Règlements du client (acomptes, soldes) et factures d'achat rattachées à l'événement.
 * Réservé à finance.view : appelé seulement quand la personne a ce droit (et la base le vérifie aussi).
 */
export async function FinanceDocsCard({ eventId }: { eventId: string }) {
  const supabase = await createClient();
  const [{ data: pays }, { data: exps }, { data: quotes }] = await Promise.all([
    supabase.from("payments").select("id, amount_mad, paid_on, method, note, invoice_id, invoices(number)").eq("event_id", eventId).order("paid_on"),
    supabase.from("expenses").select("id, label, amount_mad, paid_mad, invoice_path, proof_path, suppliers(name)").eq("event_id", eventId).order("created_at"),
    supabase.from("quotes").select("total_mad").eq("event_id", eventId).eq("status", "accepte"),
  ]);
  type P = { id: string; amount_mad: number; paid_on: string; method: string; note: string | null; invoice_id: string | null; invoices: { number: string } | null };
  type X = { id: string; label: string; amount_mad: number; paid_mad: number; invoice_path: string | null; proof_path: string | null; suppliers: { name: string } | null };
  const payments = (pays ?? []) as unknown as P[];
  const expenses = (exps ?? []) as unknown as X[];
  const sold = (quotes ?? []).reduce((a, q) => a + Number(q.total_mad), 0);
  const received = payments.reduce((a, p) => a + Number(p.amount_mad), 0);
  const rest = sold - received;

  return (
    <Card className="border-ochre-200 lg:col-span-2">
      <CardHeader icon={<Wallet />} tone="ochre" title={<span className="flex items-center gap-2">Règlements et factures d&apos;achat <Lock className="h-4 w-4 text-ochre-700" /></span>}
        subtitle="Depuis l'événement : acomptes, solde, factures fournisseurs d'origine" />
      <CardBody className="grid gap-5 md:grid-cols-2">
        <div>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-sand-50 p-2"><p className="text-xs text-ink-500">Devis accepté</p><p className="num font-bold">{formatMAD(sold)}</p></div>
            <div className="rounded-xl bg-sage-50 p-2"><p className="text-xs text-ink-500">Encaissé</p><p className="num font-bold text-sage-700">{formatMAD(received)}</p></div>
            <div className={`rounded-xl p-2 ${rest > 0 ? "bg-clay-50" : "bg-sage-50"}`}><p className="text-xs text-ink-500">Reste à payer</p><p className={`num font-bold ${rest > 0 ? "text-clay-700" : "text-sage-700"}`}>{formatMAD(Math.max(rest, 0))}</p></div>
          </div>
          {payments.length === 0 ? <p className="text-sm text-ink-500">Aucun règlement enregistré.</p> : (
            <ul className="divide-y divide-line text-sm">
              {payments.map((p, i) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block font-semibold">{i === 0 && (payments.length > 1 || rest > 0) ? "Acompte" : i === payments.length - 1 && rest <= 0 ? "Solde" : "Règlement"} · {formatDate(p.paid_on)}</span>
                    <span className="block text-xs text-ink-500">{[p.method, p.note].filter(Boolean).join(" · ")}{p.invoice_id && p.invoices ? <> · <Link className="link" href={`/factures/${p.invoice_id}`}>Facture {p.invoices.number}</Link></> : null}</span>
                  </span>
                  <span className="num font-bold">{formatMAD(p.amount_mad)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 font-bold"><Receipt className="h-4 w-4" /> Factures d&apos;achat ({expenses.length})</p>
          {expenses.length === 0 ? <p className="text-sm text-ink-500">Aucune facture d&apos;achat rattachée à cet événement.</p> : (
            <ul className="divide-y divide-line text-sm">
              {expenses.map((x) => (
                <li key={x.id}>
                  <Link href={`/factures-achat/${x.id}`} className="flex items-center justify-between gap-2 py-2 hover:bg-sand-50">
                    <span className="min-w-0">
                      <span className="block font-semibold">{x.suppliers?.name ?? x.label}</span>
                      <span className="block text-xs text-ink-500">{x.label}{x.invoice_path || x.proof_path ? " · document d'origine" : " · document manquant"}</span>
                    </span>
                    <span className="num font-bold">{formatMAD(x.amount_mad)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
