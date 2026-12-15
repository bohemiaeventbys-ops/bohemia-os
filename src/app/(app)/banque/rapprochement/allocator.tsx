"use client";

import { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { cn } from "@/lib/cn";
import type { Suggestion } from "@/lib/reconcile";
import { validateReconciliation } from "./actions";

const money = (n: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} DH`;
const r2 = (n: number) => Math.round(n * 100) / 100;
const parse = (v: string) => { const n = Number(v.replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
type Other = { id: string; supplier: string; ref: string; date: string | null; ttc: number; rest: number };

/** Factures proposées (à droite) + récapitulatif des trois montants près du bouton « Valider le rapprochement ». */
export function Allocator({ opId, opAmount, remaining, suggestions, others, next, lang = "fr" }: { opId: string; opAmount: number; remaining: number; suggestions: Suggestion[]; others: Other[]; next: string; lang?: "fr" | "ar" }) {
  const t = (fr: string, ar: string) => (lang === "ar" ? ar : fr);
  const [picked, setPicked] = useState<Record<string, string>>(() => {
    const best = suggestions[0];
    return best && best.score >= 50 ? { [best.id]: String(Math.min(best.rest, remaining)) } : {};
  });
  const [q, setQ] = useState("");
  const [extra, setExtra] = useState<Other[]>([]);
  const allocated = r2(Object.values(picked).reduce((a, v) => a + parse(v), 0));
  const left = r2(remaining - allocated);
  const over = left < -0.01;
  const found = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (n.length < 2) return [];
    const shown = new Set([...suggestions.map((s) => s.id), ...extra.map((x) => x.id)]);
    return others.filter((o) => !shown.has(o.id) && `${o.supplier} ${o.ref} ${o.rest}`.toLowerCase().includes(n)).slice(0, 8);
  }, [q, others, suggestions, extra]);

  const toggle = (id: string, rest: number) => setPicked((p) => {
    const c = { ...p };
    if (id in c) delete c[id];
    else c[id] = String(r2(Math.max(0, Math.min(rest, remaining - allocated))));
    return c;
  });
  const rows: (Other & { reasons?: string[] })[] = [...suggestions, ...extra];

  return (
    <div className="space-y-4">
      <section aria-labelledby="sugg" className="card overflow-hidden">
        <h2 id="sugg" className="border-b border-line px-4 py-3 text-base font-bold">{t("Factures proposées", "الفواتير المقترحة")}</h2>
        {rows.length === 0 && <p className="px-4 py-4 text-sm text-ink-500">{t("Aucune facture ouverte ne correspond. Cherchez-la ci-dessous, ou classez l'opération sans facture.", "ما كاينة حتى فاتورة مناسبة. قلبي عليها لتحت، ولا صنفي العملية بلا فاتورة.")}</p>}
        <ul className="divide-y divide-line">
          {rows.map((s) => {
            const on = s.id in picked;
            return (
              <li key={s.id} className={cn("p-4", on && "bg-brand-50")}>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={on} onChange={() => toggle(s.id, s.rest)} className="mt-1 h-6 w-6 shrink-0 accent-[#A64E36]" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-bold">{s.supplier}</span>
                      <span className="num font-bold">{money(s.rest)}</span>
                    </span>
                    <span className="block text-sm text-ink-500">{t("Réf.", "المرجع")} {s.ref}{s.date ? ` · ${s.date.slice(8, 10)}/${s.date.slice(5, 7)}/${s.date.slice(0, 4)}` : ""}{s.rest !== s.ttc ? <> · TTC <span className="num">{money(s.ttc)}</span></> : null}</span>
                    {s.reasons && s.reasons.length > 0 && (
                      <span className="mt-1.5 flex flex-wrap gap-1.5">
                        {s.reasons.map((r) => <span key={r} className="rounded-full bg-sand-100 px-2.5 py-0.5 text-xs font-semibold text-ink-600">{r}</span>)}
                      </span>
                    )}
                  </span>
                </label>
                {on && (
                  <label className="mt-3 flex items-center gap-3 ps-9 text-sm font-semibold text-ink-600">
                    {t("Montant affecté", "المبلغ المربوط")}
                    <input inputMode="decimal" value={picked[s.id]} onChange={(e) => setPicked({ ...picked, [s.id]: e.target.value })} className="field num h-11 w-40 text-end" aria-label={`${t("Montant affecté", "المبلغ المربوط")} : ${s.supplier}`} />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
        <div className="border-t border-line bg-sand-50 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Chercher une autre facture (fournisseur, n°, montant)", "قلبي على فاتورة أخرى (المورد، الرقم، المبلغ)")} className="field h-11 ps-9" aria-label={t("Chercher une autre facture", "قلبي على فاتورة أخرى")} />
          </div>
          {found.length > 0 && (
            <ul className="mt-2 space-y-1">
              {found.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => { setExtra([...extra, o]); setPicked({ ...picked, [o.id]: String(r2(Math.max(0, Math.min(o.rest, left)))) }); setQ(""); }}
                    className="flex min-h-tap w-full items-center justify-between gap-3 rounded-xl bg-paper px-3 text-start text-sm ring-1 ring-line hover:bg-brand-50">
                    <span className="min-w-0 truncate"><b>{o.supplier}</b> · {o.ref}</span><span className="num shrink-0 font-bold">{money(o.rest)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Récapitulatif : toujours près du bouton (collé en bas de l'écran sur téléphone) */}
      <ActionForm action={validateReconciliation} className="card sticky bottom-24 z-10 p-4 shadow-pop lg:static lg:bottom-auto lg:shadow-card">
        <input type="hidden" name="op" value={opId} />
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="alloc" value={JSON.stringify(Object.entries(picked).map(([id, v]) => ({ id, amount: parse(v) })))} />
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-sand-50 px-2 py-2"><dt className="text-xs font-semibold text-ink-500">{t("Montant de l'opération", "مبلغ العملية")}</dt><dd className="num mt-0.5 text-sm font-bold sm:text-base">{money(opAmount)}</dd></div>
          <div className="rounded-xl bg-sand-50 px-2 py-2"><dt className="text-xs font-semibold text-ink-500">{t("Montant affecté", "المبلغ المربوط")}</dt><dd className="num mt-0.5 text-sm font-bold sm:text-base">{money(r2(opAmount - remaining + allocated))}</dd></div>
          <div className={cn("rounded-xl px-2 py-2", over ? "bg-clay-100" : Math.abs(left) <= 0.01 ? "bg-sage-100" : "bg-ochre-50")}>
            <dt className="text-xs font-semibold text-ink-500">{t("Reste à affecter", "الباقي باش يتربط")}</dt>
            <dd className={cn("num mt-0.5 text-sm font-bold sm:text-base", over ? "text-clay-700" : Math.abs(left) <= 0.01 ? "text-sage-700" : "text-ochre-700")}>{money(Math.max(left, over ? left : 0))}</dd>
          </div>
        </dl>
        {over && <p role="alert" className="mt-2 text-sm font-semibold text-clay-700">{t("Vous affectez plus que le montant de l'opération.", "ربطتي كثر من مبلغ العملية.")}</p>}
        {!over && left > 0.01 && allocated > 0 && <p className="mt-2 text-sm text-ink-500">{t("Il restera", "غادي يبقى")} <span className="num font-semibold">{money(left)}</span> {t("à affecter : l'opération restera dans la liste.", "باش يتربط: العملية غادي تبقى فاللائحة.")}</p>}
        <SubmitButton size="lg" className="mt-3 w-full" disabled={allocated <= 0 || over}><Check className="h-5 w-5" /> {t("Valider le rapprochement", "أكّد المطابقة")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
