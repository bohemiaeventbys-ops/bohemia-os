import { ActionForm, FormReset, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Textarea } from "@/components/ui/field";
import { CAN_INVOICE, SUPPLIER_CATEGORIES, SUPPLIER_KIND, type Supplier } from "@/lib/suppliers";
import { saveSupplier } from "./actions";

const chip = "cursor-pointer rounded-full bg-paper px-4 py-2.5 text-base font-semibold ring-1 ring-line has-[:checked]:bg-ink has-[:checked]:text-ivory has-[:checked]:ring-ink";

export function SupplierForm({ s }: { s?: Supplier }) {
  const extra = (s?.categories ?? []).filter((c) => !SUPPLIER_CATEGORIES.includes(c));
  return (
    <ActionForm action={saveSupplier} className="space-y-5">
      {s && <input type="hidden" name="id" value={s.id} />}
      <fieldset>
        <legend className="label">C&apos;est un…</legend>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(SUPPLIER_KIND).map(([k, v]) => (
            <label key={k} className="cursor-pointer rounded-xl bg-paper px-3 py-4 text-center text-base font-bold ring-1 ring-line has-[:checked]:bg-rose-500 has-[:checked]:text-white has-[:checked]:ring-rose-500">
              <input type="radio" name="kind" value={k} defaultChecked={(s?.kind ?? "prestataire") === k} className="sr-only" />{v.label}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-ink-400">Fournisseur : on lui achète (bois, vinyle, fleurs…). Prestataire : il vient travailler sur l&apos;événement (moquette, animation…). Sous-traitant : il fabrique pour nous (impression…).</p>
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Nom"><Input name="name" required defaultValue={s?.name} placeholder="Ex. Mouna Animation" className="h-12 text-lg" /></Field>
        <Field label="Téléphone"><Input name="phone" type="tel" defaultValue={s?.phone ?? ""} placeholder="06 00 00 00 00" className="h-12 text-lg" /></Field>
      </div>
      <fieldset>
        <legend className="label">Ce qu&apos;il fait</legend>
        <div className="flex flex-wrap gap-2">
          {SUPPLIER_CATEGORIES.map((c) => (
            <label key={c} className={chip}><input type="checkbox" name="categories" value={c} defaultChecked={s?.categories.includes(c)} className="sr-only" />{c}</label>
          ))}
        </div>
        <Input name="categories_extra" defaultValue={extra.join(", ")} placeholder="Autre (séparer par des virgules)" className="mt-2" />
      </fieldset>
      <fieldset className="rounded-2xl bg-sand-50 p-4 ring-1 ring-line">
        <legend className="label px-1">Peut fournir une facture</legend>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(CAN_INVOICE).map(([k, v]) => (
            <label key={k} className="cursor-pointer rounded-xl bg-paper px-3 py-3 text-center text-base font-bold ring-1 ring-line has-[:checked]:bg-olive-700 has-[:checked]:text-white has-[:checked]:ring-olive-700">
              <input type="radio" name="can_invoice" value={k} defaultChecked={(s?.can_invoice ?? "a_verifier") === k} className="sr-only" />{v.label}
            </label>
          ))}
        </div>
        <Field label="Contact pour demander la facture" className="mt-3" hint="Nom, téléphone ou email à utiliser. Vide : le contact principal.">
          <Input name="invoice_contact" defaultValue={s?.invoice_contact ?? ""} placeholder="Ex. Comptabilité · 05 22 00 00 00" />
        </Field>
      </fieldset>
      <details className="rounded-2xl bg-sand-50 ring-1 ring-line">
        <summary className="cursor-pointer list-none px-4 py-3 text-base font-bold text-plum-700">+ Plus d&apos;infos (facultatif)</summary>
        <div className="space-y-5 border-t border-line px-4 py-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Personne à contacter"><Input name="contact_name" defaultValue={s?.contact_name ?? ""} /></Field>
            <Field label="WhatsApp" hint="Vide : même numéro que le téléphone"><Input name="whatsapp" type="tel" defaultValue={s?.whatsapp ?? ""} /></Field>
            <Field label="Email"><Input name="email" type="email" defaultValue={s?.email ?? ""} /></Field>
            <Field label="Adresse"><Input name="address" defaultValue={s?.address ?? ""} placeholder="Ex. Derb Omar, Casablanca" /></Field>
          </div>
          <fieldset>
            <legend className="label">Votre avis</legend>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className="cursor-pointer rounded-xl bg-paper px-4 py-2 text-lg ring-1 ring-line has-[:checked]:bg-ochre-400 has-[:checked]:text-white has-[:checked]:ring-ochre-400">
                  <input type="radio" name="rating" value={n} defaultChecked={s?.rating === n} className="sr-only" />{"★".repeat(n)}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Notes (tarifs, délais, conditions…)"><Textarea name="notes" defaultValue={s?.notes ?? ""} /></Field>
        </div>
      </details>
      {s && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={!s.is_active} className="h-5 w-5 accent-ink" /> Ne plus travailler avec lui (archiver)</label>}
      <div className="flex flex-wrap gap-2"><SubmitButton size="lg">{s ? "Enregistrer" : "Ajouter"}</SubmitButton><FormReset mode={s ? "edit" : "new"} /></div>
    </ActionForm>
  );
}
