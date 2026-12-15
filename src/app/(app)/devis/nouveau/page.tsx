import { PhotoStrip } from "@/components/ui/photo-strip";
import Link from "next/link";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatDate, todayISO } from "@/lib/dates";
import type { EventRow } from "@/lib/types";
import { createQuote } from "../actions";
import { FORMULA_CATEGORIES, priceText, formulaPhotos, type Formula } from "@/lib/formulas";

export const metadata = { title: "Nouveau devis" };

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ evenement?: string; client?: string }> }) {
  const sp = await searchParams;
  await requirePerm(["finance.view", "quotes.make"]);
  const supabase = await createClient();
  const [{ data: ev }, { data: cl }, { data: fo }] = await Promise.all([
    supabase.from("events").select("id, name, event_date, client_id").or(`event_date.gte.${addDays(todayISO(), -30)},event_date.is.null`).neq("status", "annule").order("event_date", { nullsFirst: true }).limit(150),
    supabase.from("clients").select("id, name").order("name"),
    supabase.from("formulas").select("*").eq("is_active", true).order("sort_order"),
  ]);
  const formulas = (fo ?? []) as Formula[];
  const packs = formulas.filter((f) => f.category === "Formules anniversaire");
  const others = FORMULA_CATEGORIES.filter((c) => c !== "Formules anniversaire").map((c) => ({ c, list: formulas.filter((f) => f.category === c) })).filter((g) => g.list.length);
  const events = (ev ?? []) as Pick<EventRow, "id" | "name" | "event_date" | "client_id">[];
  // Anniversaire formule : la formule et le nombre d'enfants de l'événement sont pré-choisis
  const { data: evF } = sp.evenement ? await supabase.from("events").select("formula_id, kids, guests").eq("id", sp.evenement).maybeSingle() : { data: null };
  const evFormula = (evF as { formula_id?: string | null; kids?: number | null; guests?: number | null } | null) ?? null;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow={<Link href="/devis" className="hover:underline">Devis & factures</Link>} title="Nouveau devis" subtitle="Choisissez l'événement : le client et le titre sont repris automatiquement. Vous pouvez aussi joindre un devis déjà fait." />
      <Card><CardBody className="py-6">
        <ActionForm action={createQuote} className="space-y-4">
          <Field label="Pour quel événement ?">
            <Select name="event_id" defaultValue={sp.evenement ?? ""}><option value="">Pas encore d&apos;événement (demande de prix)</option>{events.map((e) => <option key={e.id} value={e.id}>{e.event_date ? formatDate(e.event_date) : "Date à fixer"} · {e.name}</option>)}</Select>
          </Field>
          <Field label="Client (si pas d'événement)" hint={<Link className="link" href="/clients/nouveau?retour=/devis/nouveau">+ Nouveau client</Link>}>
            <Select name="client_id" defaultValue={sp.client ?? ""}><option value="">—</option>{(cl ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <label className="flex items-start gap-3 rounded-xl bg-sage-50 p-4 ring-1 ring-sage-200">
            <input type="checkbox" name="prefill" defaultChecked className="mt-1 h-5 w-5" />
            <span><b>Reprendre le contenu de l&apos;événement</b><span className="block text-sm text-ink-500">Les prestataires arrivent avec leur prix de vente HT. Le mobilier et ce que vous produisez : vous mettez le prix dans le devis.</span></span>
          </label>
          {formulas.length > 0 && (
            <div className="space-y-3 rounded-xl bg-rose-50 p-4 ring-1 ring-rose-200">
              <p className="font-bold">Depuis une formule (facultatif)</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Formule">
                  <Select name="formula" defaultValue={evFormula?.formula_id ?? ""}><option value="">Aucune (sur mesure)</option>{packs.filter((f) => f.pricing.mode !== "sur_mesure").map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>
                </Field>
                <Field label="Nombre d'enfants"><Input name="kids" type="number" min={1} defaultValue={evFormula?.kids ?? 20} /></Field>
                <Field label="Personnes (stands)"><Input name="guests" type="number" min={1} placeholder="= enfants" /></Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {packs.filter((f) => formulaPhotos(f.code).length > 0).map((f) => (
                  <div key={f.id} className="space-y-1"><p className="text-sm font-semibold">{f.name}</p><PhotoStrip photos={formulaPhotos(f.code)} alt={f.name} size="sm" /></div>
                ))}
              </div>
              <p className="text-sm text-ink-500">Cochez les options : mettez 1 (ou la quantité) devant ce que la cliente prend. Ateliers et stands se calculent avec le nombre d&apos;enfants / de personnes.</p>
              {others.map((g) => (
                <details key={g.c} className="rounded-lg bg-paper ring-1 ring-line">
                  <summary className="cursor-pointer px-3 py-2.5 font-semibold">{g.c} <span className="font-normal text-ink-400">({g.list.length})</span></summary>
                  <ul className="divide-y divide-line">
                    {g.list.map((f) => (
                      <li key={f.id} className="flex items-center gap-3 px-3 py-2">
                        <input type="number" name={`opt_${f.id}`} min={0} defaultValue={0} inputMode="numeric" className="field h-10 w-16 text-center" aria-label={`Quantité ${f.name}`} />
                        <span className="min-w-0 flex-1 text-sm"><b>{f.name}</b><span className="block text-xs text-ink-500">{priceText(f.pricing)}{f.made_by ? ` · ${f.made_by}` : ""}</span></span>
                        <PhotoStrip photos={formulaPhotos(f.code).slice(0, 1)} alt={f.name} size="sm" />
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          )}
          <Field label="Titre (facultatif)"><Input name="title" placeholder="Ex. Décoration mariage, Anniversaire 1 an" /></Field>
          <div className="rounded-xl border border-dashed border-line bg-sand-50 p-4">
            <p className="mb-3 text-sm font-medium">Devis déjà fait ailleurs ? (facultatif)</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Fichier du devis (PDF ou photo)"><Input type="file" name="file" accept="application/pdf,image/*" /></Field>
              <Field label="Montant HT (DH)"><Input name="amount_ht" inputMode="decimal" placeholder="Ex. 12000" /></Field>
            </div>
          </div>
          <SubmitButton size="lg">Créer le devis</SubmitButton>
        </ActionForm>
      </CardBody></Card>
    </div>
  );
}
