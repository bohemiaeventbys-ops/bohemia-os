import Link from "next/link";
import { Eye, FileText } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { buttonClass } from "@/components/ui/button";
import { requireSession } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { INVOICE, cashT, dh, type InvoiceStatus } from "@/lib/caisse";
import { loadRegisters, pickRegister } from "@/lib/caisse-server";
import { CashNav } from "../cash-nav";
import { setInvoiceStatus } from "../actions";

export const metadata = { title: "Caisse : factures à récupérer" };

type Due = { id: string; reference: string; doc_number: string | null; op_date: string; amount: number; motif: string; invoice_status: InvoiceStatus; invoice_last_request: string | null;
  invoice_requests: number; supplier_id: string | null; supplier_name: string | null; can_invoice: string | null; invoice_contact: string | null; attachments: number; first_attachment: string | null };

/** Rappel de fin de semaine : toutes les dépenses « Facture à demander » ou « Facture demandée », regroupées par fournisseur, + la liste « À vérifier ». */
export default async function InvoicesDuePage({ searchParams }: { searchParams: Promise<{ caisse?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const lang = await getLang();
  const t = cashT(lang);
  const supabase = await createClient();
  const registers = await loadRegisters(supabase);
  const reg = pickRegister(registers, sp.caisse);
  const manager = s.can("finance.view");
  if (!reg) return <Card><Empty title={t.noRegister} /></Card>;
  const { data } = await supabase.rpc("cash_invoices_due", { p_register: reg.id });
  const rows = ((data ?? []) as Due[]).map((r) => ({ ...r, amount: Number(r.amount) }));
  const due = rows.filter((r) => r.invoice_status !== "a_verifier");
  const check = rows.filter((r) => r.invoice_status === "a_verifier");
  const groups = new Map<string, Due[]>();
  for (const r of due) {
    const k = r.supplier_name ?? "Sans fournisseur";
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const canEditSupplier = s.can("suppliers.manage") || manager;

  const Row = ({ r }: { r: Due }) => (
    <li className="flex flex-wrap items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1 basis-full sm:basis-auto">
        <Link href={`/caisse/${r.id}`} className="font-semibold hover:underline">{r.motif}</Link>
        <p className="text-xs text-ink-400">{formatDate(r.op_date)} · {r.reference}{r.invoice_last_request ? ` · ${t.lastRequest} : ${formatDate(r.invoice_last_request)}` : ` · jamais demandée`}</p>
      </div>
      <span className="font-bold tabular-nums" dir="ltr">{dh(r.amount)}</span>
      <Badge tone={INVOICE[r.invoice_status].tone}>{lang === "ar" ? INVOICE[r.invoice_status].ar : INVOICE[r.invoice_status].fr}</Badge>
      <span className="flex flex-wrap gap-1">
        {r.first_attachment && <a href={`/caisse/fichier/${r.first_attachment}`} target="_blank" className={buttonClass("ghost", "sm")}><Eye className="h-4 w-4" />{t.ticket}</a>}
        {r.doc_number && <a href={`/caisse/${r.id}/pdf`} target="_blank" className={buttonClass("ghost", "sm")}><FileText className="h-4 w-4" />Bon</a>}
        {r.invoice_status !== "a_verifier" && (
          <ActionForm action={setInvoiceStatus}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="demandee" />
            <SubmitButton size="sm" variant="warning">{t.markRequested}</SubmitButton></ActionForm>
        )}
        <Link href={`/caisse/${r.id}#facture`} className={buttonClass("success", "sm")}>{t.attachInvoice}</Link>
      </span>
    </li>
  );

  return (
    <>
      <PageHeader title={t.invoices} subtitle="Toutes semaines confondues, jusqu'à réception de la facture. Le solde de caisse ne change pas." />
      <CashNav active="factures" lang={lang} manager={manager} registers={registers} current={reg} invoicesDue={due.length} />
      <div className="space-y-6">
        {groups.size === 0 && <Card><Empty title="Aucune facture à récupérer." /></Card>}
        {Array.from(groups.entries()).map(([name, list]) => {
          const first = list[0];
          return (
            <Card key={name}>
              <CardHeader title={name} tone="clay"
                subtitle={<span>{list.length} dépense(s) · {dh(list.reduce((a, r) => a + r.amount, 0))}{first.invoice_contact ? ` · Contact : ${first.invoice_contact}` : ""}</span>}
                action={first.supplier_id ? <Link href={`/fournisseurs/${first.supplier_id}`} className="link text-sm">Fiche fournisseur</Link> : undefined} />
              <ul className="divide-y divide-line">{list.map((r) => <Row key={r.id} r={r} />)}</ul>
            </Card>
          );
        })}

        <Card>
          <CardHeader title="À vérifier" tone="mist" subtitle="Confirmer si le fournisseur peut fournir une facture (puis mettre à jour sa fiche)." />
          {check.length === 0 ? <CardBody><p className="text-sm text-ink-400">Rien à vérifier.</p></CardBody> : (
            <ul className="divide-y divide-line">
              {check.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                    <Link href={`/caisse/${r.id}`} className="font-semibold hover:underline">{r.motif}</Link>
                    <p className="text-xs text-ink-400">{r.supplier_name ?? "Sans fournisseur"} · {formatDate(r.op_date)} · {r.reference}</p>
                  </div>
                  <span className="font-bold tabular-nums" dir="ltr">{dh(r.amount)}</span>
                  <span className="flex flex-wrap gap-1">
                    <ActionForm action={setInvoiceStatus}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="a_demander" />
                      <SubmitButton size="sm" variant="secondary">Oui, à demander</SubmitButton></ActionForm>
                    <Link href={`/caisse/${r.id}#facture`} className={buttonClass("ghost", "sm")}>Pas de facture…</Link>
                    {r.supplier_id && canEditSupplier && <Link href={`/fournisseurs/${r.supplier_id}/modifier`} className={buttonClass("ghost", "sm")}>Fiche fournisseur</Link>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
