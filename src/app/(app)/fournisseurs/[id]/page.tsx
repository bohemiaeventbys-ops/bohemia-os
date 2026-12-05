import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Mail, MapPin, Pencil, Phone, ShoppingCart, Star, User } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { CAN_INVOICE, PURCHASE_BUCKET, vatOf, PURCHASE_STATUS, SERVICE_STATUS, SUPPLIER_KIND, type EventService, type Expense, type Purchase, type Supplier } from "@/lib/suppliers";
import type { EventRow } from "@/lib/types";
import { ContactButtons } from "../contact-buttons";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { addSupplierInvoice, paySupplierInvoice, saveSupplierBank } from "../actions";
import { DataTable } from "@/components/ui/data-table";
import { signedUrls } from "@/lib/storage";
import { todayISO } from "@/lib/dates";
import { ProductsCard } from "./products-card";

export const metadata = { title: "Fournisseur" };

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const { data: x } = await supabase.from("suppliers").select("*").eq("id", id).maybeSingle<Supplier>();
  if (!x) notFound();
  const fin = s.can("finance.view");
  const [{ data: svc }, { data: pur }, { data: exp }] = await Promise.all([
    supabase.from("event_services").select("*").eq("supplier_id", id).order("service_date", { ascending: false }).limit(50),
    supabase.from("purchase_requests").select("*").eq("supplier_id", id).order("created_at", { ascending: false }).limit(50),
    fin ? supabase.from("expenses").select("*").eq("supplier_id", id) : Promise.resolve({ data: [] }),
  ]);
  const { data: bank } = fin
    ? await supabase.from("supplier_bank").select("*").eq("supplier_id", id).maybeSingle<{ bank_name: string | null; rib: string | null; payment_mode: string; invoices_ttc: boolean }>()
    : { data: null };
  const services = (svc ?? []) as EventService[];
  const purchases = (pur ?? []) as Purchase[];
  const expenses = (exp ?? []) as Expense[];
  const evIds = Array.from(new Set([...services.map((v) => v.event_id), ...expenses.map((e) => e.event_id).filter((v): v is string => !!v)]));
  const files = fin ? await signedUrls(supabase, PURCHASE_BUCKET, expenses.flatMap((e) => [e.invoice_path, e.proof_path])) : new Map<string, string>();
  const { data: recentEv } = fin ? await supabase.from("events").select("id, name, event_date").order("event_date", { ascending: false }).limit(80) : { data: [] };
  const sortedExp = [...expenses].sort((a, b) => (b.invoice_date ?? b.created_at).localeCompare(a.invoice_date ?? a.created_at));
  const PAYM: Record<string, string> = { virement: "Virement", especes: "Espèces", cheque: "Chèque" };
  const { data: evData } = evIds.length ? await supabase.from("events").select("id, name, event_date").in("id", evIds) : { data: [] };
  const events = new Map(((evData ?? []) as Pick<EventRow, "id" | "name" | "event_date">[]).map((e) => [e.id, e]));
  const expBySvc = new Map(expenses.filter((e) => e.service_id).map((e) => [e.service_id!, e]));
  const total = expenses.reduce((a, e) => a + Number(e.amount_mad), 0);
  const unpaid = expenses.reduce((a, e) => a + Math.max(0, Number(e.amount_mad) - Number(e.paid_mad)), 0);

  return (
    <>
      <PageHeader eyebrow={<Link href="/fournisseurs" className="hover:underline">Fournisseurs & prestataires</Link>}
        title={x.name}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={SUPPLIER_KIND[x.kind].tone}>{SUPPLIER_KIND[x.kind].label}</Badge>{!x.is_active && <Badge>Archivé</Badge>}{x.categories.join(" · ")}</span>}
        actions={<>
          <ContactButtons s={x} size="lg" />
          {s.can("suppliers.manage") && <ButtonLink href={`/fournisseurs/${id}/modifier`} variant="secondary" size="lg"><Pencil className="h-4 w-4" /> Modifier</ButtonLink>}
        </>} />

      <ProductsCard x={x} s={s} />

      {fin && (
        <details className="group mb-6 rounded-2xl bg-paper ring-1 ring-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-lg font-bold">Factures et paiements ({sortedExp.length}){unpaid > 0 && <span className="text-sm font-bold text-clay-700">reste {formatMAD(unpaid)}</span>}</summary>
          <section className="space-y-3 border-t border-line p-4">
          <DataTable exportName={`factures-${x.name}`} empty="Aucune facture enregistrée pour ce fournisseur."
            columns={[
              { key: "date", label: "Date", type: "date" },
              { key: "number", label: "N° facture", filter: "text" },
              { key: "label", label: "Objet", filter: "text" },
              { key: "event", label: "Événement", filter: "select" },
              { key: "ht", label: "HT", type: "money", sum: true },
              { key: "tva", label: "TVA", type: "money", sum: true },
              { key: "ttc", label: "TTC", type: "money", sum: true },
              { key: "rest", label: "Reste", type: "money", sum: true },
              { key: "paid", label: "Payée", type: "badge", filter: "select" },
              { key: "how", label: "Paiement", filter: "select" },
              { key: "proof", label: "Justificatif" },
            ]}
            rows={sortedExp.map((e) => {
              const ttc = Number(e.amount_mad), tva = vatOf(ttc, Number(e.vat_rate ?? 0)), rest = Math.max(0, ttc - Number(e.paid_mad));
              const paid = rest <= 0 ? "✓ Payée" : Number(e.paid_mad) > 0 ? "Partielle" : "✗ Non payée";
              return {
                id: e.id, view: e.invoice_path ? files.get(e.invoice_path) : null, viewExternal: true,
                cells: { date: e.invoice_date ?? e.created_at.slice(0, 10), number: e.invoice_number, label: e.label, event: e.event_id ? events.get(e.event_id)?.name : null,
                  ht: ttc - tva, tva, ttc, rest, paid, how: e.payment_method ? (PAYM[e.payment_method] ?? e.payment_method) : null,
                  proof: e.proof_path ? "Oui" : null },
                tones: { paid: rest <= 0 ? "sage" : Number(e.paid_mad) > 0 ? "ochre" : "clay" },
              };
            })} />
          <p className="text-xs text-ink-500">L&apos;œil ouvre la facture. Les justificatifs de paiement s&apos;ouvrent ci-dessous.</p>
          {sortedExp.some((e) => e.proof_path || Number(e.amount_mad) > Number(e.paid_mad)) && (
            <Card>
              <ul className="divide-y divide-line">
                {sortedExp.filter((e) => e.proof_path || Number(e.amount_mad) > Number(e.paid_mad)).map((e) => {
                  const rest = Math.max(0, Number(e.amount_mad) - Number(e.paid_mad));
                  return (
                    <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <span className="min-w-0 flex-1 font-medium">{e.invoice_number ? `Facture ${e.invoice_number}` : e.label}</span>
                      {e.proof_path && files.get(e.proof_path) && <a href={files.get(e.proof_path)} target="_blank" rel="noreferrer" className="font-semibold text-sage-700 underline">Voir le justificatif</a>}
                      {rest > 0 && (
                        <ActionForm action={paySupplierInvoice} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="id" value={e.id} />
                          <Field label="Montant payé"><Input name="amount" inputMode="decimal" defaultValue={String(rest)} className="h-10 w-28" /></Field>
                          <Field label="Le"><Input type="date" name="paid_at" defaultValue={todayISO()} className="h-10" /></Field>
                          <Field label="Par"><Select name="payment_method" defaultValue="virement" className="h-10"><option value="virement">Virement</option><option value="especes">Espèces</option><option value="cheque">Chèque</option></Select></Field>
                          <Field label="Capture du paiement"><Input type="file" name="proof" accept="image/*,application/pdf" className="h-10 w-48" /></Field>
                          <SubmitButton size="sm" variant="success">Marquer payé</SubmitButton>
                        </ActionForm>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="Ajouter une facture de ce fournisseur" subtitle="Montant TTC. Si elle est déjà payée, indiquez le montant payé et joignez la capture du virement." />
            <CardBody>
              <ActionForm action={addSupplierInvoice} resetOnSuccess className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input type="hidden" name="supplier_id" value={id} />
                <Field label="N° de facture"><Input name="invoice_number" /></Field>
                <Field label="Date de la facture"><Input type="date" name="invoice_date" defaultValue={todayISO()} /></Field>
                <Field label="Objet"><Input name="label" placeholder="Ex. Impression vinyle 20 m²" /></Field>
                <Field label="Événement (facultatif)">
                  <Select name="event_id" defaultValue=""><option value="">—</option>{((recentEv ?? []) as Pick<EventRow, "id" | "name" | "event_date">[]).map((ev) => <option key={ev.id} value={ev.id}>{formatDate(ev.event_date)} · {ev.name}</option>)}</Select>
                </Field>
                <Field label="Montant TTC (DH)"><Input name="amount_mad" inputMode="decimal" required /></Field>
                <label className="block"><span className="label">TVA</span>
                  <span className="flex h-11 items-center gap-2 rounded-xl border-2 border-sage-500 bg-sage-50 px-3 text-sm font-semibold text-sage-700">
                    <input type="checkbox" name="with_vat" defaultChecked={bank?.invoices_ttc ?? true} className="h-5 w-5" /> TVA 20 % incluse
                  </span>
                </label>
                <Field label="Fichier de la facture"><Input type="file" name="file" accept="image/*,application/pdf" /></Field>
                <Field label="Déjà payé (DH)"><Input name="paid_mad" inputMode="decimal" placeholder="0" /></Field>
                <Field label="Payé le"><Input type="date" name="paid_at" defaultValue={todayISO()} /></Field>
                <Field label="Par"><Select name="payment_method" defaultValue={bank?.payment_mode === "especes" ? "especes" : "virement"}><option value="virement">Virement</option><option value="especes">Espèces</option><option value="cheque">Chèque</option></Select></Field>
                <Field label="Capture du paiement"><Input type="file" name="proof" accept="image/*,application/pdf" /></Field>
                <div className="flex items-end"><SubmitButton>Enregistrer la facture</SubmitButton></div>
              </ActionForm>
            </CardBody>
          </Card>
          </section>
        </details>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader icon={<CalendarDays />} tone="rose" title="Sur nos événements" subtitle={`${services.length} prestation(s)`} />
            {services.length === 0 ? <Empty title="Pas encore de prestation.">Ajoutez-la depuis la page de l&apos;événement.</Empty> : (
              <ul className="divide-y divide-line">
                {services.map((v) => {
                  const ev = events.get(v.event_id);
                  const e = expBySvc.get(v.id);
                  return (
                    <li key={v.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <Link href={`/evenements/${v.event_id}`} className="font-semibold hover:underline">{ev?.name ?? "Événement"}</Link>
                        <p className="text-sm text-ink-500">{v.description} · {formatDate(v.service_date ?? ev?.event_date)}</p>
                      </div>
                      {fin && e && <span className="text-sm font-semibold tabular-nums">{formatMAD(e.amount_mad)}</span>}
                      <Badge tone={SERVICE_STATUS[v.status].tone}>{SERVICE_STATUS[v.status].label}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader icon={<ShoppingCart />} tone="teal" title="Achats chez lui" subtitle={`${purchases.length} commande(s)`} />
            {purchases.length === 0 ? <Empty title="Aucun achat." /> : (
              <ul className="divide-y divide-line">
                {purchases.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                    <Link href={`/achats/${p.id}`} className="min-w-0 flex-1 font-medium hover:underline">{p.title}</Link>
                    <span className="text-sm text-ink-400">{formatDate(p.created_at.slice(0, 10))}</span>
                    <Badge tone={PURCHASE_STATUS[p.status].tone}>{PURCHASE_STATUS[p.status].label}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="order-first space-y-6 xl:order-none">
          <Card>
            <CardHeader title="Coordonnées" />
            <CardBody className="space-y-3 text-sm">
              {x.contact_name && <p className="flex gap-2"><User className="h-4 w-4 text-ink-300" />{x.contact_name}</p>}
              {x.phone && <p className="flex gap-2 tabular-nums"><Phone className="h-4 w-4 text-ink-300" />{x.phone}</p>}
              {x.email && <p className="flex gap-2"><Mail className="h-4 w-4 text-ink-300" /><a className="link" href={`mailto:${x.email}`}>{x.email}</a></p>}
              {x.address && <p className="flex gap-2"><MapPin className="h-4 w-4 text-ink-300" />{x.address}</p>}
              {x.rating && <p className="flex items-center gap-1 text-ochre-600">{Array.from({ length: x.rating }, (_, i) => <Star key={i} className="h-4 w-4 fill-current" />)}</p>}
              {x.notes && <p className="whitespace-pre-line rounded-xl bg-sand-50 p-3 text-ink-600">{x.notes}</p>}
              <p className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <span className="font-medium">Peut fournir une facture :</span>
                <Badge tone={CAN_INVOICE[x.can_invoice ?? "a_verifier"]?.tone ?? "ochre"}>{CAN_INVOICE[x.can_invoice ?? "a_verifier"]?.label ?? "À vérifier"}</Badge>
              </p>
              {x.invoice_contact && <p className="text-ink-600">Contact facture : {x.invoice_contact}</p>}
            </CardBody>
          </Card>
          {fin && (
            <Card>
              <CardHeader title="Montants (confidentiel)" subtitle="Direction et commerciale" />
              <CardBody className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-xl bg-sand-50 p-3"><p className="text-xs text-ink-400">Total</p><p className="font-display text-2xl font-semibold">{formatMAD(total)}</p></div>
                <div className={`rounded-xl p-3 ${unpaid > 0 ? "bg-clay-50" : "bg-sage-50"}`}><p className="text-xs text-ink-400">Reste à payer</p><p className="font-display text-2xl font-semibold">{formatMAD(unpaid)}</p></div>
              </CardBody>
            </Card>
          )}
          {fin && (
            <Card>
              <CardHeader title="Banque et paiement" subtitle="Confidentiel : direction et commerciale" />
              <CardBody>
                <ActionForm action={saveSupplierBank} className="space-y-3">
                  <input type="hidden" name="supplier_id" value={id} />
                  <Field label="Banque"><Input name="bank_name" defaultValue={bank?.bank_name ?? ""} placeholder="Ex. Attijariwafa Bank" /></Field>
                  <Field label="RIB (24 chiffres)"><Input name="rib" defaultValue={bank?.rib ?? ""} inputMode="numeric" /></Field>
                  <Field label="Paiement habituel">
                    <Select name="payment_mode" defaultValue={bank?.payment_mode ?? "virement"}>
                      <option value="virement">Virement</option><option value="especes">Espèces</option><option value="cheque">Chèque</option><option value="mixte">Virement ou espèces</option>
                    </Select>
                  </Field>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="invoices_ttc" defaultChecked={bank?.invoices_ttc ?? true} className="h-5 w-5" /> Nous remet une facture TTC</label>
                  <SubmitButton variant="secondary">Enregistrer</SubmitButton>
                </ActionForm>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
