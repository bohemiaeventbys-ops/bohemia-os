import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { cn } from "@/lib/cn";
import { remainingOf, type PurchaseInvoice } from "@/lib/purchase-status";
import { suggest, type BankOp } from "@/lib/reconcile";
import { Allocator } from "./allocator";
import { getLang } from "@/lib/lang";
import { L } from "@/lib/l10n";
import { markNoInvoice } from "./actions";

export const metadata = { title: "Rapprochement bancaire" };
export const dynamic = "force-dynamic";

/** Rapprochement : l'opération du relevé à gauche, les factures proposées à droite, les trois montants avant de valider. */
export default async function ReconcilePage({ searchParams }: { searchParams: Promise<{ op?: string }> }) {
  const sp = await searchParams;
  await requirePerm("finance.view");
  const lang = await getLang();
  const t = L(lang);
  const supabase = await createClient();
  const [{ data: ops }, { data: exps }, { data: su }] = await Promise.all([
    supabase.from("bank_lines").select("id, op_date, label, debit, supplier_id, expense_id, invoice_id, no_invoice")
      .eq("account", "banque").gt("debit", 0).eq("no_invoice", false).is("invoice_id", null).is("expense_id", null)
      .order("op_date", { ascending: false }).limit(500),
    supabase.from("expenses").select("*").or("reconcile.is.null,reconcile.not.in.(banque,cash)").limit(3000),
    supabase.from("suppliers").select("id, name"),
  ]);
  const queue = (ops ?? []) as BankOp[];
  const { data: al } = queue.length ? await supabase.from("bank_allocations").select("bank_line_id, amount").in("bank_line_id", queue.map((o) => o.id)) : { data: [] };
  const done = new Map<string, number>();
  for (const a of (al ?? []) as { bank_line_id: string; amount: number }[]) done.set(a.bank_line_id, (done.get(a.bank_line_id) ?? 0) + Number(a.amount));
  const names = new Map(((su ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const open = ((exps ?? []) as PurchaseInvoice[]).filter((e) => remainingOf(e) > 0);

  const idx = Math.max(0, queue.findIndex((o) => o.id === sp.op));
  const op = queue[idx];
  const prev = queue[idx - 1], next = queue[idx + 1];

  if (!op) {
    return (
      <>
        <PageHeader title={t("Rapprochement bancaire", "مطابقة البنك")} />
        <div className="card p-8 text-center">
          <p className="text-xl font-bold text-sage-700">{t("Tout est rapproché ✓", "كلشي مربوط ✓")}</p>
          <p className="mt-2 text-ink-500">{t("Aucune opération du relevé n'attend de facture.", "ما كاينة حتى عملية كتسنى فاتورة.")}</p>
          <Link href="/factures-achat" className="link mt-4 inline-block">{t("Voir les factures d'achat", "شوف فواتير الشراء")}</Link>
        </div>
      </>
    );
  }
  const remaining = Math.round((Number(op.debit) - (done.get(op.id) ?? 0)) * 100) / 100;
  const suggestions = suggest(op, remaining, open, (id) => (id ? names.get(id) ?? "" : ""), lang);
  const others = open.map((e) => ({ id: e.id, supplier: (e.supplier_id && names.get(e.supplier_id)) || e.label, ref: e.invoice_number ?? e.label, date: e.invoice_date, ttc: Number(e.amount_mad), rest: remainingOf(e) }));
  const nextHref = next ? `/banque/rapprochement?op=${next.id}` : "/banque/rapprochement";

  return (
    <>
      <PageHeader title={t("Rapprochement bancaire", "مطابقة البنك")} subtitle={lang === "ar" ? `${queue.length} عملية فالكشف باش تربطيها` : `${queue.length} opération${queue.length > 1 ? "s" : ""} du relevé à rapprocher`} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-6">
        {/* Gauche : l'opération bancaire */}
        <div className="space-y-4">
          <section aria-labelledby="op" className="card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="op" className="text-sm font-semibold text-ink-500">{t("Opération bancaire", "العملية البنكية")} <span className="num">{idx + 1}/{queue.length}</span></h2>
              <div className="flex gap-1">
                {prev ? <Link href={`/banque/rapprochement?op=${prev.id}`} className="grid h-tap w-tap place-items-center rounded-xl ring-1 ring-line hover:bg-sand-50" aria-label={t("Opération précédente", "العملية اللي قبل")}><ChevronLeft className="h-5 w-5 rtl:rotate-180" /></Link> : <span className="h-tap w-tap" />}
                {next ? <Link href={nextHref} className="grid h-tap w-tap place-items-center rounded-xl ring-1 ring-line hover:bg-sand-50" aria-label={t("Opération suivante", "العملية اللي من بعد")}><ChevronRight className="h-5 w-5 rtl:rotate-180" /></Link> : <span className="h-tap w-tap" />}
              </div>
            </div>
            <p className="mt-3 text-lg font-bold leading-snug" dir="auto">{op.label}</p>
            <p className="mt-1 text-sm text-ink-500">{formatDate(op.op_date)}{op.supplier_id && names.get(op.supplier_id) ? ` · ${names.get(op.supplier_id)}` : ""}</p>
            <p className="num mt-4 text-start text-3xl font-bold text-ink">{formatMAD(op.debit)}</p>
            {remaining < Number(op.debit) && <p className="num mt-1 text-start text-sm font-semibold text-ochre-700">{t("Déjà affecté", "تربط من قبل")} : {formatMAD(Number(op.debit) - remaining)}</p>}
            <ActionForm action={markNoInvoice} className="mt-4 border-t border-line pt-3">
              <input type="hidden" name="op" value={op.id} />
              <input type="hidden" name="next" value={nextHref} />
              <SubmitButton variant="ghost" size="md" className="w-full justify-start">{t("Pas de facture (frais, salaire, transfert…)", "بلا فاتورة (مصاريف، خلصة، تحويل…)")}</SubmitButton>
            </ActionForm>
          </section>
          <details className="card hidden overflow-hidden lg:block" open>
            <summary className="cursor-pointer border-b border-line px-4 py-3 text-sm font-bold">{t("Toutes les opérations à rapprocher", "كل العمليات اللي خاصها تتربط")}</summary>
            <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto">
              {queue.map((o) => (
                <li key={o.id}>
                  <Link href={`/banque/rapprochement?op=${o.id}`} aria-current={o.id === op.id ? "true" : undefined}
                    className={cn("flex min-h-tap items-center justify-between gap-3 px-4 py-2 text-sm hover:bg-sand-50", o.id === op.id && "bg-brand-50 font-semibold")}>
                    <span className="min-w-0"><span className="block text-xs text-ink-400">{formatDate(o.op_date)}</span><span className="block truncate" dir="auto">{o.label}</span></span>
                    <span className="num shrink-0 font-semibold">{formatMAD(o.debit)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        </div>
        {/* Droite : les factures proposées et la validation */}
        <Allocator lang={lang} key={op.id} opId={op.id} opAmount={Number(op.debit)} remaining={remaining} suggestions={suggestions} others={others} next={nextHref} />
      </div>
    </>
  );
}
