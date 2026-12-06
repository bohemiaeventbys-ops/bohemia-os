import { Receipt } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import { Field, Input, Select } from "@/components/ui/field";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { signedUrls } from "@/lib/storage";
import { formatDate, formatDateTime, todayISO } from "@/lib/dates";
import { formatMAD, fullName } from "@/lib/format";
import type { Tone } from "@/lib/labels";
import { addExpense, correctExpense, invoiceReceived } from "./actions";
import { DecideButtons, DeleteExpense } from "./buttons";

export const metadata = { title: "Dépenses et justificatifs" };
export const dynamic = "force-dynamic";

type Exp = {
  id: string; employee_id: string; spent_on: string; label: string; supplier: string | null; amount: number; paid_with: string;
  ticket_path: string | null; invoice_status: "pas_besoin" | "a_reclamer" | "recue"; invoice_path: string | null; invoice_received_at: string | null;
  status: "soumise" | "validee" | "refusee"; decision_note: string | null; created_at: string;
};
const STATUS: Record<Exp["status"], { label: string; tone: Tone }> = {
  soumise: { label: "À valider", tone: "ochre" }, validee: { label: "Validée", tone: "sage" }, refusee: { label: "Refusée", tone: "clay" },
};
const PAID: Record<string, string> = { especes: "Espèces", carte: "Carte", perso: "Mon argent (à rembourser)", virement: "Virement" };

/** Dépenses du personnel : chacun ne voit que les siennes ; la propriétaire voit tout, valide et corrige (tracé). */
export default async function DepensesPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const owner = s.can("finance.view");
  const supabase = await createClient();
  const { data } = await supabase.from("staff_expenses").select("*").order("spent_on", { ascending: false }).limit(500);
  const all = (data ?? []) as Exp[];
  const mine = all.filter((e) => e.employee_id === s.employee.id);
  const views = [
    { key: "mes", label: "Mes dépenses", list: mine },
    { key: "factures", label: "Factures à réclamer", list: (owner ? all : mine).filter((e) => e.invoice_status === "a_reclamer" && e.status !== "refusee") },
    ...(owner ? [{ key: "valider", label: "À valider", list: all.filter((e) => e.status === "soumise") }, { key: "toutes", label: "Toutes", list: all }] : []),
  ];
  const vue = views.find((v) => v.key === sp.vue) ?? views[0];
  const ids = vue.list.map((e) => e.id);
  const [{ data: emps }, { data: corr }, { data: evs }] = await Promise.all([
    owner ? supabase.from("employees").select("id, first_name, last_name") : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("staff_expense_corrections").select("*").in("expense_id", ids).order("created_at") : Promise.resolve({ data: [] }),
    supabase.from("events").select("id, name, event_date").gte("event_date", todayISO().slice(0, 8) + "01").order("event_date").limit(60),
  ]);
  const people = new Map(((emps ?? []) as { id: string; first_name: string; last_name: string }[]).map((e) => [e.id, e]));
  // Les fichiers ne sont signés que pour les lignes que la base a laissé lire (RLS ci-dessus)
  const urls = await signedUrls(createAdminClient(), "expense-docs", vue.list.flatMap((e) => [e.ticket_path, e.invoice_path]), 1800);
  const corrections = (corr ?? []) as { id: string; expense_id: string; field: string; before_value: string; after_value: string; reason: string; created_at: string }[];
  const total = vue.list.filter((e) => e.status !== "refusee").reduce((n, e) => n + Number(e.amount), 0);

  return (
    <div className="space-y-5">
      <PageHeader title="Dépenses et justificatifs" subtitle={owner ? "Dépenses du personnel, tickets, factures fournisseurs à réclamer." : "Vos achats pour Bohemia : montant, ticket, facture à réclamer. Vous seul(e) et la Direction les voyez."} />
      <Tabs active={vue.key} items={views.map((v) => ({ key: v.key, label: v.label, href: `/depenses?vue=${v.key}`, count: v.list.length }))} />

      {vue.key === "mes" && (
        <Card>
          <CardHeader tone="teal" icon={<Receipt />} title="Nouvelle dépense" subtitle="Prenez le ticket en photo" />
          <CardBody>
            <ActionForm action={addExpense} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
              <Field label="Date"><Input type="date" name="spent_on" defaultValue={todayISO()} required /></Field>
              <Field label="Montant (DH)"><Input name="amount" inputMode="decimal" placeholder="250" required /></Field>
              <Field label="Qu'avez-vous acheté ?" className="sm:col-span-2"><Input name="label" placeholder="Vis, colle, gasoil…" required /></Field>
              <Field label="Chez qui ? (fournisseur)"><Input name="supplier" placeholder="Bricoma, station…" /></Field>
              <Field label="Payé avec">
                <Select name="paid_with" defaultValue="especes">{Object.entries(PAID).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              </Field>
              <Field label="Pour un événement (facultatif)" className="sm:col-span-2">
                <Select name="event_id" defaultValue=""><option value="">—</option>{(evs ?? []).map((e) => <option key={e.id} value={e.id}>{e.name} · {formatDate(e.event_date)}</option>)}</Select>
              </Field>
              <Field label="Ticket (photo ou PDF)"><Input type="file" name="ticket" accept="image/*,application/pdf" capture="environment" /></Field>
              <label className="flex items-center gap-3 self-end rounded-xl bg-ochre-50 px-3 py-3 text-[15px] font-semibold ring-1 ring-ochre-200">
                <input type="checkbox" name="a_reclamer" className="h-5 w-5" /> Facture à réclamer au fournisseur
              </label>
              <div className="sm:col-span-2"><SubmitButton size="lg" className="w-full">Enregistrer la dépense</SubmitButton></div>
            </ActionForm>
          </CardBody>
        </Card>
      )}

      {vue.list.length === 0 ? <Card><Empty icon={<Receipt className="h-8 w-8" />} title="Rien ici pour le moment." /></Card> : (
        <Card>
          <div className="flex items-center justify-between border-b border-line px-5 py-3 text-sm text-ink-500">
            <span>{vue.list.length} ligne(s)</span><span className="font-bold text-ink">Total : {formatMAD(total)}</span>
          </div>
          <ul className="divide-y divide-line">
            {vue.list.map((e) => (
              <li key={e.id} className="space-y-2 px-5 py-4" data-testid="expense">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-full min-w-0 sm:w-auto sm:flex-1">
                    <span className="block text-[15px] font-semibold">{e.label}</span>
                    <span className="block text-sm text-ink-500">
                      {formatDate(e.spent_on)}{e.supplier ? ` · ${e.supplier}` : ""} · {PAID[e.paid_with] ?? e.paid_with}
                      {owner && e.employee_id !== s.employee.id ? ` · ${fullName(people.get(e.employee_id))}` : ""}
                    </span>
                  </span>
                  <span className="text-[17px] font-bold tabular-nums">{formatMAD(e.amount)}</span>
                  <Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge>
                  {e.invoice_status === "a_reclamer" && <Badge tone="clay">Facture à réclamer</Badge>}
                  {e.invoice_status === "recue" && <Badge tone="sage">Facture reçue</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {e.ticket_path && urls.get(e.ticket_path) ? <a href={urls.get(e.ticket_path)} target="_blank" rel="noreferrer" className="rounded-lg bg-mist-50 px-2.5 py-1 font-semibold text-mist-700 ring-1 ring-mist-200">🧾 Ticket</a> : <span className="text-clay-700">Pas de ticket</span>}
                  {e.invoice_path && urls.get(e.invoice_path) && <a href={urls.get(e.invoice_path)} target="_blank" rel="noreferrer" className="rounded-lg bg-sage-50 px-2.5 py-1 font-semibold text-sage-800 ring-1 ring-sage-200">📄 Facture</a>}
                  {e.decision_note && <span className="text-ink-500">« {e.decision_note} »</span>}
                  {e.employee_id === s.employee.id && e.status === "soumise" && <DeleteExpense id={e.id} />}
                  {owner && e.status === "soumise" && <DecideButtons id={e.id} />}
                </div>
                {e.invoice_status === "a_reclamer" && (e.employee_id === s.employee.id || owner) && (
                  <ActionForm action={invoiceReceived} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={e.id} />
                    <input type="file" name="invoice" accept="image/*,application/pdf" className="max-w-[14rem] text-sm" />
                    <SubmitButton size="sm" variant="success">Facture reçue</SubmitButton>
                  </ActionForm>
                )}
                {corrections.filter((c) => c.expense_id === e.id).map((c) => (
                  <p key={c.id} className="rounded-lg bg-sand-50 px-3 py-1.5 text-sm text-ink-600">✏️ Corrigé le {formatDateTime(c.created_at)} : {c.field} {c.before_value} → {c.after_value} (motif : {c.reason})</p>
                ))}
                {owner && e.status === "validee" && (
                  <details className="text-sm">
                    <summary className="cursor-pointer font-semibold text-ink-500">Corriger (motif obligatoire, gardé dans l&apos;historique)</summary>
                    <ActionForm action={correctExpense} className="mt-2 grid gap-2 sm:grid-cols-3">
                      <input type="hidden" name="id" value={e.id} />
                      <Input name="amount" inputMode="decimal" placeholder={`Montant (${e.amount})`} />
                      <Input name="label" placeholder="Libellé" />
                      <Input name="reason" placeholder="Motif" required />
                      <SubmitButton size="sm" className="sm:col-span-3">Enregistrer la correction</SubmitButton>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
