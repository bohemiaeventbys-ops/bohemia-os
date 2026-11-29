import Link from "next/link";
import { Plus } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { ButtonLink } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PhotoStrip } from "@/components/ui/photo-strip";
import { FORMULA_CATEGORIES, formulaPhotos, priceText, type Formula } from "@/lib/formulas";
import { addFormula, saveFormula } from "./actions";

export const metadata = { title: "Formules" };

/** Formules toutes prêtes et options, avec leur prix de vente HT et qui s'en occupe. Servent à faire un devis en 1 clic. */
export default async function FormulasPage() {
  await requirePerm("finance.view");
  const supabase = await createClient();
  const { data, error } = await supabase.from("formulas").select("*").order("sort_order").order("name");
  const all = (data ?? []) as Formula[];
  const cats = Array.from(new Set([...FORMULA_CATEGORIES, ...all.map((f) => f.category)]));
  return (
    <>
      <PageHeader eyebrow={<Link href="/devis" className="hover:underline">Devis & factures</Link>} title="Formules et options"
        subtitle="Prix de vente HT. Dans « Nouveau devis », choisissez une formule et les options : le devis se remplit tout seul."
        actions={<ButtonLink href="/devis/nouveau" size="lg"><Plus className="h-4 w-4" /> Nouveau devis</ButtonLink>} />
      {error && <p className="mb-4 rounded-xl bg-clay-50 px-4 py-3 font-semibold text-clay-700 ring-1 ring-clay-200">Installez d&apos;abord le SQL « formules » dans Supabase.</p>}
      <div className="space-y-6">
        {cats.map((c) => {
          const list = all.filter((f) => f.category === c);
          if (!list.length) return null;
          return (
            <Card key={c}>
              <CardHeader title={c} subtitle={`${list.length} élément(s)`} />
              <ul className="divide-y divide-line">
                {list.map((f) => (
                  <li key={f.id}>
                    <details>
                      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-5 py-3">
                        {formulaPhotos(f.code)[0] && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={formulaPhotos(f.code)[0]} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl object-cover ring-1 ring-line" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className={`block font-semibold ${f.is_active ? "" : "text-ink-400 line-through"}`}>{f.name}</span>
                          <span className="block text-xs text-ink-500">{f.made_by ?? "Qui s'en occupe ?"}</span>
                        </span>
                        <span className="text-end text-sm font-bold tabular-nums">{priceText(f.pricing)}</span>
                      </summary>
                      <div className="space-y-3 border-t border-line bg-sand-50/60 px-5 py-4">
                        <PhotoStrip photos={formulaPhotos(f.code)} alt={f.name} />
                        {f.included?.length > 0 && (
                          <div className="grid gap-2 text-sm sm:grid-cols-2">
                            {f.included.map((s) => <div key={s.section}><p className="font-semibold">{s.section}</p><p className="text-ink-600">{s.items.join(" · ")}</p></div>)}
                          </div>
                        )}
                        <FormulaForm f={f} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
        <Card>
          <CardHeader title="Ajouter une option" subtitle="Animation, gonflable, atelier, stand, option…" />
          <ActionForm action={addFormula} resetOnSuccess className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
            <Field label="Nom"><Input name="name" required /></Field>
            <Field label="Rubrique"><Select name="category" defaultValue="Options">{FORMULA_CATEGORIES.filter((c) => c !== "Formules anniversaire").map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Prix de vente HT (DH)"><Input name="price" inputMode="decimal" required /></Field>
            <Field label="Prix"><Select name="mode" defaultValue="forfait"><option value="forfait">Forfait</option><option value="par_enfant">Par enfant</option></Select></Field>
            <Field label="Qui s'en occupe"><Input name="made_by" placeholder="Ex. Bohemia, Mouna, Romaïsa" /></Field>
            <Field label="Détail"><Input name="description" /></Field>
            <div className="sm:col-span-2"><SubmitButton>Ajouter</SubmitButton></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}

function FormulaForm({ f }: { f: Formula }) {
  const p = f.pricing;
  return (
    <ActionForm action={saveFormula} className="space-y-3">
      <input type="hidden" name="id" value={f.id} />
      <input type="hidden" name="mode" value={p.mode} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nom"><Input name="name" defaultValue={f.name} /></Field>
        <Field label="Qui s'en occupe"><Input name="made_by" defaultValue={f.made_by ?? ""} placeholder="Ex. Bohemia, Mouna, Romaïsa" /></Field>
      </div>
      <div className="grid gap-3 rounded-xl bg-ochre-50 p-3 sm:grid-cols-4">
        {p.mode === "paliers" && <>
          {["10", "15", "20"].map((t) => <Field key={t} label={`${t} enfants (DH)`}><Input name={`p${t}`} inputMode="decimal" defaultValue={p.prices[t] ?? ""} /></Field>)}
          <Field label="Par enfant en plus (DH)"><Input name="extra" inputMode="decimal" defaultValue={p.extra} /></Field>
        </>}
        {p.mode === "stand" && <>
          <Field label="Prix de base (DH)"><Input name="base" inputMode="decimal" defaultValue={p.base} /></Field>
          <Field label="Pour (personnes)"><Input name="min" inputMode="numeric" defaultValue={p.min} /></Field>
          <Field label="Par personne en plus (DH)"><Input name="per_pers" inputMode="decimal" defaultValue={p.per_pers} /></Field>
        </>}
        {(p.mode === "forfait" || p.mode === "par_enfant") && <>
          <Field label={p.mode === "par_enfant" ? "Prix par enfant (DH)" : "Prix (DH)"}><Input name="price" inputMode="decimal" defaultValue={p.price} /></Field>
          {p.mode === "forfait" && <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" name="from" defaultChecked={!!p.from} className="h-5 w-5" /> « à partir de »</label>}
        </>}
      </div>
      <Field label="Détail (repris dans le devis)"><Textarea name="description" rows={2} defaultValue={f.description ?? ""} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={!f.is_active} className="h-5 w-5" /> Ne plus proposer</label>
      <SubmitButton>Enregistrer</SubmitButton>
    </ActionForm>
  );
}
