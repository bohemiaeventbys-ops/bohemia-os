"use client";

import { useEffect, useMemo, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { ENTRY_KINDS, EXIT_KINDS, INVOICE, KIND, cashT, type CashKind, type CashLine, type FormOptions, type InvoiceStatus } from "@/lib/caisse";
import { CashFiles } from "./cash-files";
import { paymentCandidates, saveMovement } from "./actions";

const chip = "cursor-pointer rounded-xl bg-paper px-3 py-3 text-start ring-1 ring-line transition has-[:checked]:ring-2 has-[:checked]:ring-olive-700 has-[:checked]:bg-butter/60";

function suggest(o: FormOptions, supplierId: string): InvoiceStatus {
  const s = o.suppliers.find((x) => x.id === supplierId);
  return s?.can_invoice === "oui" ? "a_demander" : s?.can_invoice === "non" ? "sans_facture" : "a_verifier";
}

export function MovementForm({ registerId, activities, direction, options, today, lang, initial, defaultActivity }: {
  registerId: string; activities: string[]; direction: "entree" | "sortie"; options: FormOptions; today: string; lang: "fr" | "ar";
  initial?: CashLine | null; defaultActivity?: string | null;
}) {
  const t = cashT(lang);
  const kinds = direction === "entree" ? ENTRY_KINDS : EXIT_KINDS;
  const [kind, setKind] = useState<CashKind>(initial?.kind ?? kinds[0]);
  const [eventId, setEventId] = useState(initial?.event_id ?? "");
  const [clientId, setClientId] = useState(initial?.client_id ?? "");
  const [supplierId, setSupplierId] = useState(initial?.supplier_id ?? "");
  const [inv, setInv] = useState<InvoiceStatus>(initial?.invoice_status ?? "a_verifier");
  const [invTouched, setInvTouched] = useState(!!initial?.invoice_status);
  const [cands, setCands] = useState<Awaited<ReturnType<typeof paymentCandidates>>>([]);
  const [paymentId, setPaymentId] = useState(initial?.payment_id ?? "");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [advanceId, setAdvanceId] = useState(initial?.advance_id ?? "");
  const label = (k: CashKind) => (lang === "ar" ? KIND[k].ar : KIND[k].fr);

  useEffect(() => { if (!invTouched && supplierId) setInv(suggest(options, supplierId)); }, [supplierId, invTouched, options]);
  useEffect(() => {
    if (kind !== "client") return;
    let live = true;
    paymentCandidates(registerId, eventId || null, clientId || null).then((r) => { if (live) setCands(r); }).catch(() => setCands([]));
    return () => { live = false; };
  }, [kind, eventId, clientId, registerId]);
  const events = useMemo(() => (clientId ? options.events.filter((e) => !e.client_id || e.client_id === clientId) : options.events), [clientId, options.events]);
  const adv = options.advances.find((a) => a.id === advanceId);
  const supplier = options.suppliers.find((s) => s.id === supplierId);

  return (
    <ActionForm action={saveMovement} className="space-y-6">
      <input type="hidden" name="register_id" value={registerId} />
      {initial && <input type="hidden" name="id" value={initial.id} />}
      <fieldset>
        <legend className="label">{direction === "entree" ? t.newEntry : t.newExit}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {kinds.map((k) => (
            <label key={k} className={chip}>
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              <span className="block text-base font-bold">{label(k)}</span>
              <span className="block text-xs text-ink-400">{KIND[k].hint}</span>
            </label>
          ))}
        </div>
        {(kind === "retrait_banque" || kind === "depot_banque") && <p className="mt-2 rounded-lg bg-mist-50 px-3 py-2 text-sm text-mist-700">{t.transfer}</p>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.amount}>
          <Input name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className="h-14 text-2xl font-bold tabular-nums" dir="ltr" />
        </Field>
        <Field label={t.date}><Input name="op_date" type="date" required defaultValue={initial?.op_date ?? today} max={today} className="h-14 text-lg" /></Field>
      </div>

      {kind === "client" && (
        <div className="space-y-4 rounded-2xl bg-sage-50 p-4 ring-1 ring-sage-200">
          <fieldset>
            <legend className="label">{t.paymentType}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["acompte", "solde"] as const).map((v) => (
                <label key={v} className={chip}><input type="radio" name="client_payment_type" value={v} defaultChecked={(initial?.client_payment_type ?? "acompte") === v} className="sr-only" />
                  <span className="text-base font-bold">{v === "acompte" ? t.deposit : t.balancePay}</span></label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.client}>
              <Select name="client_id" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">—</option>
                {options.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label={t.event}>
              <Select name="event_id" value={eventId} onChange={(e) => { setEventId(e.target.value); const ev = options.events.find((x) => x.id === e.target.value); if (ev?.client_id && !clientId) setClientId(ev.client_id); }}>
                <option value="">—</option>
                {events.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.date.slice(8, 10)}/{e.date.slice(5, 7)}</option>)}
              </Select>
            </Field>
          </div>
          {cands.length > 0 && (
            <fieldset>
              <legend className="label">{t.candidates}</legend>
              <div className="space-y-2">
                <label className={cn(chip, "flex items-center gap-2")}><input type="radio" name="payment_id" value="" checked={!paymentId} onChange={() => setPaymentId("")} className="sr-only" />{t.newPayment}</label>
                {cands.map((c) => (
                  <label key={c.id} className={cn(chip, "flex items-center gap-2")}>
                    <input type="radio" name="payment_id" value={c.id} checked={paymentId === c.id} onChange={() => { setPaymentId(c.id); setAmount(String(c.amount_mad)); }} className="sr-only" />
                    <span className="font-semibold tabular-nums">{Number(c.amount_mad).toLocaleString("fr-FR")} DH</span>
                    <span className="text-sm text-ink-500">· {c.paid_on.split("-").reverse().join("/")} · {c.method}{c.invoice ? ` · ${c.invoice}` : ""}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      )}

      {kind === "depense" && (
        <div className="space-y-4 rounded-2xl bg-clay-50 p-4 ring-1 ring-clay-200">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.supplier} hint={supplier?.invoice_contact ? `Contact facture : ${supplier.invoice_contact}` : undefined}>
              <Select name="supplier_id" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">—</option>
                {options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label={t.event}>
              <Select name="event_id" defaultValue={initial?.event_id ?? ""}>
                <option value="">—</option>
                {options.events.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.date.slice(8, 10)}/{e.date.slice(5, 7)}</option>)}
              </Select>
            </Field>
          </div>
          <Field label={t.invoice} hint={supplierId && !invTouched ? t.suggested : INVOICE[inv].help}>
            <Select name="invoice_status" value={inv} onChange={(e) => { setInv(e.target.value as InvoiceStatus); setInvTouched(true); }}>
              {(["a_demander", "demandee", "recue", "sans_facture", "a_verifier"] as InvoiceStatus[]).map((k) => <option key={k} value={k}>{lang === "ar" ? INVOICE[k].ar : INVOICE[k].fr}</option>)}
            </Select>
          </Field>
          {inv === "sans_facture" && <Field label={t.noInvoiceReason}><Input name="no_invoice_reason" required defaultValue={initial?.no_invoice_reason ?? ""} placeholder="Ex. marché, vendeur sans facture" /></Field>}
          {inv === "recue" && <p className="text-sm text-ink-500">Joignez la facture ci-dessous (type « Facture ») : la relance s&apos;arrêtera.</p>}
        </div>
      )}

      {kind === "avance" && (
        <div className="grid gap-4 rounded-2xl bg-ochre-50 p-4 ring-1 ring-ochre-200 sm:grid-cols-2">
          <Field label={t.employee}>
            <Select name="employee_id" required defaultValue={initial?.employee_id ?? ""}>
              <option value="">—</option>
              {options.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
          </Field>
          <Field label={t.event}>
            <Select name="event_id" defaultValue={initial?.event_id ?? ""}>
              <option value="">—</option>
              {options.events.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.date.slice(8, 10)}/{e.date.slice(5, 7)}</option>)}
            </Select>
          </Field>
          <p className="text-sm text-ochre-800 sm:col-span-2">Au retour : ouvrez l&apos;avance, joignez les tickets et saisissez seulement la monnaie rendue.</p>
        </div>
      )}

      {kind === "retour_avance" && (
        <div className="space-y-2 rounded-2xl bg-teal-50 p-4 ring-1 ring-teal-200">
          <Field label="Avance concernée">
            <Select name="advance_id" required value={advanceId} onChange={(e) => setAdvanceId(e.target.value)}>
              <option value="">—</option>
              {options.advances.map((a) => <option key={a.id} value={a.id}>{a.reference} · {a.employee} · {Number(a.amount).toLocaleString("fr-FR")} DH</option>)}
            </Select>
          </Field>
          {adv && <p className="text-sm text-teal-800">Avance de {Number(adv.amount).toLocaleString("fr-FR")} DH, déjà rendu {Number(adv.returned).toLocaleString("fr-FR")} DH.</p>}
        </div>
      )}

      {kind === "remboursement" && (
        <div className="grid gap-4 rounded-2xl bg-plum-50 p-4 ring-1 ring-plum-200 sm:grid-cols-2">
          <Field label={t.client}>
            <Select name="client_id" defaultValue={initial?.client_id ?? ""}><option value="">—</option>{options.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Field label={t.employee}>
            <Select name="employee_id" defaultValue={initial?.employee_id ?? ""}><option value="">—</option>{options.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>
          </Field>
          <Field label={t.event}>
            <Select name="event_id" defaultValue={initial?.event_id ?? ""}><option value="">—</option>{options.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>
          </Field>
          <Field label={t.beneficiary} hint="Si ce n'est ni un client ni l'équipe"><Input name="beneficiary" defaultValue={initial?.beneficiary ?? ""} /></Field>
        </div>
      )}

      {(kind === "autre_entree" || kind === "autre_sortie") && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.beneficiary}><Input name="beneficiary" defaultValue={initial?.beneficiary ?? ""} /></Field>
          <Field label={t.event}>
            <Select name="event_id" defaultValue={initial?.event_id ?? ""}><option value="">—</option>{options.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>
          </Field>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.motif}>
          <Input name="motif" required defaultValue={initial?.motif ?? (kind === "retour_avance" ? "Monnaie rendue" : "")}
            placeholder={kind === "depense" ? "Ex. ballons et scotch, Marjane" : kind === "depot_banque" ? "Ex. dépôt agence Attijari" : ""} className="h-12" />
        </Field>
        {activities.length > 0 && (
          <Field label={t.activity}>
            <Select name="activity" defaultValue={initial?.activity ?? defaultActivity ?? activities[0]}>
              {activities.map((a) => <option key={a} value={a}>{a}</option>)}
            </Select>
          </Field>
        )}
      </div>

      <CashFiles registerId={registerId} lang={lang} label={kind === "retrait_banque" || kind === "depot_banque" ? "Bordereau bancaire" : t.files}
        defaultKind={kind === "retrait_banque" || kind === "depot_banque" ? "bordereau" : kind === "client" ? "recu" : "ticket"} />

      <Field label="Note (facultatif)"><Textarea name="note" defaultValue={initial?.note ?? ""} rows={2} /></Field>

      <div className="flex flex-col gap-2 sm:flex-row">
        <SubmitButton size="lg" name="intent" value="post" className="w-full sm:w-auto">{t.savePost}</SubmitButton>
        <SubmitButton size="lg" variant="secondary" name="intent" value="draft" className="w-full sm:w-auto">{t.saveDraft}</SubmitButton>
      </div>
      <p className="text-xs text-ink-400">{t.postHint}</p>
    </ActionForm>
  );
}
