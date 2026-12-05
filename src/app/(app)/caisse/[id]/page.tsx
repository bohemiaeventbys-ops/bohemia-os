import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Eye, FileText, Pencil } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { requireSession } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, todayISO } from "@/lib/dates";
import { ATTACH, INVOICE, KIND, STATUS_TONE, cashT, counterpart, dh, isTransfer, needsProof, type AttachmentKind, type CashLine } from "@/lib/caisse";
import { cn } from "@/lib/cn";
import { CashFiles } from "../cash-files";
import {
  addAttachments, correctMovement, deleteDraft, postMovement, removeAttachment, requestCorrection, resolveCorrection, returnAdvance, setInvoiceStatus,
} from "../actions";

export const metadata = { title: "Caisse : mouvement" };

type Att = { id: string; kind: AttachmentKind; path: string; file_name: string | null; mime: string | null; created_at: string; uploaded_by: string | null };
type Hist = { id: number; action: string; reason: string | null; created_at: string; actor_id: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null };
type Req = { id: string; reason: string; status: string; created_at: string; resolution: string | null };

const ACTIONS: Record<string, string> = {
  creation: "Saisie", modification_brouillon: "Brouillon modifié", definitif: "Enregistré définitivement", correction: "Correction (direction)",
  annulation: "Annulation (direction)", facture: "Statut de facture", piece: "Pièce ajoutée", piece_retiree: "Pièce retirée",
  demande_correction: "Correction demandée", avance_cloturee: "Avance clôturée",
};

export default async function CashMovementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireSession();
  const lang = await getLang();
  const t = cashT(lang);
  const supabase = await createClient();
  const { data: m } = await supabase.from("cash_movements").select("id, register_id, op_date").eq("id", id).maybeSingle();
  if (!m) notFound();
  const [{ data: rows }, { data: reg }, { data: atts }, { data: hist }, { data: reqs }, { data: emps }, { data: returns }] = await Promise.all([
    supabase.rpc("cash_journal", { p_register: m.register_id, p_from: m.op_date, p_to: m.op_date }),
    supabase.from("cash_registers").select("*").eq("id", m.register_id).single(),
    supabase.from("cash_attachments").select("*").eq("movement_id", id).order("created_at"),
    supabase.from("cash_movement_history").select("*").eq("movement_id", id).order("created_at", { ascending: false }),
    supabase.from("cash_correction_requests").select("*").eq("movement_id", id).order("created_at", { ascending: false }),
    supabase.from("employees").select("id, first_name, last_name"),
    supabase.from("cash_movements").select("id, reference, amount, op_date, status").eq("advance_id", id).order("op_date"),
  ]);
  const l = ((rows ?? []) as CashLine[]).find((x) => x.id === id);
  if (!l || !reg) notFound();
  const amount = Number(l.amount);
  const manager = s.can("finance.view");
  const mine = l.created_by === s.employee.id;
  const draft = l.status === "brouillon";
  const posted = l.status === "definitif";
  const names = new Map((emps ?? []).map((e) => [e.id as string, `${e.first_name} ${e.last_name ?? ""}`.trim()]));
  const attachments = (atts ?? []) as Att[];
  const history = (hist ?? []) as Hist[];
  const requests = (reqs ?? []) as Req[];
  const pending = requests.filter((r) => r.status === "en_attente");
  const returned = (returns ?? []).filter((r) => r.status === "definitif").reduce((a, r) => a + Number(r.amount), 0);
  const kindLabel = lang === "ar" ? KIND[l.kind].ar : KIND[l.kind].fr;

  return (
    <>
      <PageHeader eyebrow={`${l.reference}${l.doc_number ? ` · ${l.doc_number}` : ""}`} title={kindLabel}
        subtitle={reg.name} actions={<Link href="/caisse" className="link text-sm">← {t.back}</Link>} />

      {sp.ok && <p className="mb-4 rounded-xl bg-sage-100 px-4 py-3 text-sage-800">{sp.ok === "definitif" ? "Enregistré définitivement : le solde est à jour." : "Brouillon enregistré : il ne compte pas encore dans le solde."}</p>}

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <CardBody className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <p className={cn("font-display text-4xl font-semibold tabular-nums", l.direction === "entree" ? "text-sage-700" : "text-clay-700")} dir="ltr">
                  {l.direction === "entree" ? "+" : "−"}{dh(amount)}
                </p>
                <Badge tone={STATUS_TONE[l.status]}>{draft ? t.draft : posted ? t.posted : t.cancelled}</Badge>
                {isTransfer(l.kind) && <Badge tone="mist">Transfert banque</Badge>}
                {l.open_correction && <Badge tone="plum">{t.correctionPending}</Badge>}
              </div>
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <Info k={t.date} v={formatDate(l.op_date)} />
                <Info k={t.motif} v={l.motif} />
                {l.activity && <Info k={t.activity} v={l.activity} />}
                {counterpart(l) && <Info k={l.client_name ? t.client : l.supplier_name ? t.supplier : l.employee_name ? t.employee : t.beneficiary} v={counterpart(l)!} />}
                {l.client_name && l.supplier_name && <Info k={t.supplier} v={l.supplier_name} />}
                {l.event_id && <Info k={t.event} v={<Link className="link" href={`/evenements/${l.event_id}`}>{l.event_name}</Link>} />}
                {l.client_payment_type && <Info k={t.paymentType} v={l.client_payment_type === "acompte" ? t.deposit : t.balancePay} />}
                {l.payment_id && <Info k="Paiement" v="Relié au dossier client (pas de doublon)" />}
                <Info k={t.author} v={`${l.author_name ?? "—"} · ${formatDateTime(l.created_at)}`} />
                {l.posted_at && <Info k={t.posted} v={formatDateTime(l.posted_at)} />}
                {l.note && <Info k="Note" v={l.note} />}
              </dl>
              <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                {posted && l.doc_number && (
                  <a href={`/caisse/${l.id}/pdf`} target="_blank" className={buttonClass("primary", "md")}>
                    <FileText className="h-4 w-4" />{l.kind === "client" ? t.pdfReceipt : t.pdfVoucher}
                  </a>
                )}
                {draft && (mine || manager) && (
                  <>
                    <ActionForm action={postMovement}><input type="hidden" name="id" value={l.id} /><SubmitButton variant="success">{t.post}</SubmitButton></ActionForm>
                    <Link href={`/caisse/${l.id}/modifier`} className={buttonClass("secondary", "md")}><Pencil className="h-4 w-4" />{t.edit}</Link>
                    <ActionForm action={deleteDraft}><input type="hidden" name="id" value={l.id} /><SubmitButton variant="danger">{t.delete}</SubmitButton></ActionForm>
                  </>
                )}
              </div>
            </CardBody>
          </Card>

          {l.kind === "depense" && l.invoice_status && l.status !== "annule" && (
            <Card id="facture">
              <CardHeader title={t.invoice} tone={INVOICE[l.invoice_status].tone}
                subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={INVOICE[l.invoice_status].tone}>{lang === "ar" ? INVOICE[l.invoice_status].ar : INVOICE[l.invoice_status].fr}</Badge>
                  {l.invoice_last_request && <span>{t.lastRequest} : {formatDate(l.invoice_last_request)}{l.invoice_requests > 1 ? ` (${l.invoice_requests} demandes)` : ""}</span>}</span>} />
              <CardBody className="space-y-4">
                <p className="text-sm text-ink-500">{INVOICE[l.invoice_status].help} Le solde de caisse ne change pas.</p>
                {l.no_invoice_reason && <p className="text-sm">Motif sans facture : {l.no_invoice_reason}</p>}
                {l.invoice_status !== "recue" && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <ActionForm action={setInvoiceStatus}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="status" value="demandee" />
                        <SubmitButton variant="warning">{t.markRequested}</SubmitButton></ActionForm>
                      {l.invoice_status !== "a_demander" && <ActionForm action={setInvoiceStatus}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="status" value="a_demander" />
                        <SubmitButton variant="secondary">{INVOICE.a_demander.fr}</SubmitButton></ActionForm>}
                      {l.invoice_status !== "a_verifier" && <ActionForm action={setInvoiceStatus}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="status" value="a_verifier" />
                        <SubmitButton variant="secondary">{INVOICE.a_verifier.fr}</SubmitButton></ActionForm>}
                    </div>
                    <ActionForm action={addAttachments} className="space-y-3 rounded-xl bg-sage-50 p-3 ring-1 ring-sage-200">
                      <input type="hidden" name="id" value={l.id} /><input type="hidden" name="register_id" value={reg.id} /><input type="hidden" name="force_kind" value="facture" />
                      <CashFiles registerId={reg.id} lang={lang} fixedKind="facture" label={t.attachInvoice} />
                      <SubmitButton variant="success">{t.attachInvoice}</SubmitButton>
                    </ActionForm>
                    {l.invoice_status !== "sans_facture" && (
                      <ActionForm action={setInvoiceStatus} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="id" value={l.id} /><input type="hidden" name="status" value="sans_facture" />
                        <Field label={t.noInvoiceReason} className="min-w-[14rem] flex-1"><Input name="reason" required placeholder="Ex. vendeur au marché, pas de facture" /></Field>
                        <SubmitButton variant="secondary">{INVOICE.sans_facture.fr}</SubmitButton>
                      </ActionForm>
                    )}
                  </>
                )}
              </CardBody>
            </Card>
          )}

          {l.kind === "avance" && posted && (
            <Card>
              <CardHeader title={t.advanceReturn} tone="ochre" subtitle={l.advance_settled_at ? `Clôturée · monnaie rendue ${dh(returned)} · dépensé ${dh(amount - returned)}` : `Remis : ${dh(amount)} à ${l.employee_name ?? "—"}`} />
              <CardBody className="space-y-3">
                {(returns ?? []).length > 0 && (
                  <ul className="text-sm">{(returns ?? []).map((r) => <li key={r.id}><Link className="link" href={`/caisse/${r.id}`}>{r.reference}</Link> · {formatDate(r.op_date)} · {dh(Number(r.amount))}{r.status !== "definitif" ? ` (${r.status})` : ""}</li>)}</ul>
                )}
                {!l.advance_settled_at && (
                  <ActionForm action={returnAdvance} className="space-y-4">
                    <input type="hidden" name="id" value={l.id} /><input type="hidden" name="register_id" value={reg.id} />
                    <CashFiles registerId={reg.id} lang={lang} defaultKind="ticket" label="Tickets et justificatifs des achats faits avec l'avance" />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label={t.changeReturned} hint="0 si tout a été dépensé. Seule cette monnaie entre dans la caisse.">
                        <Input name="change" inputMode="decimal" defaultValue="0" className="h-14 text-2xl font-bold" dir="ltr" />
                      </Field>
                      <Field label={t.date}><Input type="date" name="op_date" defaultValue={todayISO()} max={todayISO()} className="h-14" /></Field>
                    </div>
                    <SubmitButton size="lg" variant="success">Enregistrer le retour</SubmitButton>
                  </ActionForm>
                )}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title={t.attachmentsTitle} subtitle={needsProof({ ...l, attachments: attachments.length }) ? "Pièce manquante : ajoutez le ticket, le bon ou le bordereau." : undefined} tone={needsProof({ ...l, attachments: attachments.length }) ? "clay" : "neutral"} />
            <CardBody className="space-y-4">
              {attachments.length > 0 && (
                <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
                  {attachments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      <Badge tone={a.kind === "facture" ? "sage" : "neutral"}>{lang === "ar" ? ATTACH[a.kind].ar : ATTACH[a.kind].fr}</Badge>
                      <span className="min-w-0 flex-1 truncate text-sm">{a.file_name ?? a.path.split("/").pop()}</span>
                      <span className="text-xs text-ink-400">{formatDateTime(a.created_at)}</span>
                      <a href={`/caisse/fichier/${a.id}`} target="_blank" className={buttonClass("ghost", "sm")}><Eye className="h-4 w-4" /></a>
                      <a href={`/caisse/fichier/${a.id}?telecharger=1`} className={buttonClass("ghost", "sm")}><Download className="h-4 w-4" /></a>
                      {(manager || (draft && a.uploaded_by === s.employee.id)) && (
                        <ActionForm action={removeAttachment}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="attachment_id" value={a.id} />
                          <SubmitButton size="sm" variant="ghost">Retirer</SubmitButton></ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {l.status !== "annule" && (
                <ActionForm action={addAttachments} className="space-y-3">
                  <input type="hidden" name="id" value={l.id} /><input type="hidden" name="register_id" value={reg.id} />
                  <CashFiles registerId={reg.id} lang={lang} defaultKind={isTransfer(l.kind) ? "bordereau" : l.kind === "client" ? "recu" : "ticket"} label={t.addAttachments} />
                  <SubmitButton variant="secondary">{t.addAttachments}</SubmitButton>
                </ActionForm>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          {posted && !manager && (
            <Card>
              <CardHeader title={t.askCorrection} tone="plum" />
              <CardBody>
                <ActionForm action={requestCorrection} className="space-y-3" resetOnSuccess>
                  <input type="hidden" name="id" value={l.id} />
                  <Field label={t.correctionReason}><Textarea name="reason" required rows={3} placeholder="Ex. le montant réel est 440 DH, erreur de frappe" /></Field>
                  <SubmitButton variant="secondary">{t.askCorrection}</SubmitButton>
                </ActionForm>
              </CardBody>
            </Card>
          )}

          {manager && pending.length > 0 && (
            <Card>
              <CardHeader title="Demandes de correction" tone="plum" />
              <CardBody className="space-y-3">
                {pending.map((r) => (
                  <div key={r.id} className="rounded-xl bg-plum-50 p-3 text-sm">
                    <p className="font-semibold">{r.reason}</p>
                    <p className="text-xs text-ink-400">{formatDateTime(r.created_at)}</p>
                    <ActionForm action={resolveCorrection} className="mt-2 space-y-2">
                      <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="id" value={l.id} />
                      <Input name="note" placeholder="Réponse (facultatif)" />
                      <div className="flex gap-2"><SubmitButton size="sm" variant="ghost" name="decision" value="non">Refuser</SubmitButton></div>
                    </ActionForm>
                    <p className="mt-1 text-xs text-ink-500">Pour accepter : corrigez l&apos;écriture ci-dessous, la demande se ferme toute seule.</p>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          {manager && posted && (
            <Card>
              <CardHeader title="Corriger l'écriture" subtitle="Direction seule · l'ancienne version reste dans l'historique" tone="ink" />
              <CardBody>
                <ActionForm action={correctMovement} className="space-y-3">
                  <input type="hidden" name="id" value={l.id} />
                  <Field label={t.amount}><Input name="amount" inputMode="decimal" defaultValue={String(amount)} dir="ltr" /></Field>
                  <Field label={t.date}><Input type="date" name="op_date" defaultValue={l.op_date} /></Field>
                  <Field label={t.motif}><Input name="motif" defaultValue={l.motif} /></Field>
                  {reg.activities.length > 0 && (
                    <Field label={t.activity}>
                      <Select name="activity" defaultValue={l.activity ?? ""}>{reg.activities.map((a: string) => <option key={a} value={a}>{a}</option>)}</Select>
                    </Field>
                  )}
                  <Field label="Note"><Input name="note" defaultValue={l.note ?? ""} /></Field>
                  <Field label="Motif de la correction (obligatoire)"><Textarea name="reason" required rows={2} /></Field>
                  <div className="flex flex-wrap gap-2">
                    <SubmitButton name="intent" value="save">Corriger</SubmitButton>
                    <SubmitButton name="intent" value="cancel" variant="danger">Annuler l&apos;écriture</SubmitButton>
                  </div>
                </ActionForm>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title={t.historyTitle} />
            <CardBody>
              <ol className="space-y-3 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="border-s-2 border-line ps-3">
                    <p className="font-semibold">{ACTIONS[h.action] ?? h.action}</p>
                    <p className="text-xs text-ink-400">{formatDateTime(h.created_at)} · {h.actor_id ? names.get(h.actor_id) ?? "—" : "Système"}</p>
                    {h.reason && <p className="text-ink-600">{h.reason}</p>}
                    {h.action === "correction" && h.old_data && h.new_data && <Diff a={h.old_data} b={h.new_data} />}
                  </li>
                ))}
                {requests.filter((r) => r.status !== "en_attente").map((r) => (
                  <li key={r.id} className="border-s-2 border-plum-200 ps-3 text-ink-500">Demande « {r.reason} » : {r.status === "traitee" ? "traitée" : "refusée"}{r.resolution ? ` (${r.resolution})` : ""}</li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}

function Info({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">{k}</dt><dd className="mt-0.5 text-ink">{v}</dd></div>;
}

const FIELDS: Record<string, string> = { amount: "Montant", op_date: "Date", motif: "Motif", activity: "Activité", note: "Note", status: "Statut" };
function Diff({ a, b }: { a: Record<string, unknown>; b: Record<string, unknown> }) {
  const changed = Object.keys(FIELDS).filter((k) => String(a[k] ?? "") !== String(b[k] ?? ""));
  if (!changed.length) return null;
  return <ul className="mt-1 text-xs text-ink-500">{changed.map((k) => <li key={k}>{FIELDS[k]} : {String(a[k] ?? "—")} → {String(b[k] ?? "—")}</li>)}</ul>;
}
