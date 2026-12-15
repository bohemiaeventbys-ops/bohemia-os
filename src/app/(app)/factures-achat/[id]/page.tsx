import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { DocumentButton, DocumentPane } from "@/components/ui/document-viewer";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { signedUrls } from "@/lib/storage";
import { vatOf } from "@/lib/suppliers";
import { getLang } from "@/lib/lang";
import { L } from "@/lib/l10n";
import { dueOf, purchaseStatus, remainingOf, type PurchaseInvoice } from "@/lib/purchase-status";

export const metadata = { title: "Facture d'achat" };

type Payment = { key: string; date: string | null; label: string; amount: number; how: string };

/** Une facture d'achat : document original en grand (ordinateur) ou bouton « Voir le document » (téléphone), informations et règlements. */
export default async function PurchaseInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requirePerm(["finance.view", "invoices.missing"]);
  const supabase = await createClient();
  const { data } = await supabase.from("expenses").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const e = data as PurchaseInvoice;
  const fin = s.can("finance.view");
  const lang = await getLang();
  const t = L(lang);
  const evId = (e as { event_id?: string | null }).event_id ?? null;
  const [{ data: sup }, { data: lines }, alloc, { data: ev }] = await Promise.all([
    e.supplier_id ? supabase.from("suppliers").select("id, name").eq("id", e.supplier_id).maybeSingle() : Promise.resolve({ data: null }),
    fin ? supabase.from("bank_lines").select("id, op_date, label, debit, account").eq("expense_id", id).order("op_date") : Promise.resolve({ data: [] }),
    fin ? supabase.from("bank_allocations").select("id, amount, bank_line_id, bank_lines(op_date, label, account)").eq("expense_id", id) : Promise.resolve({ data: [], error: null }),
    evId ? supabase.from("events").select("id, name, event_date").eq("id", evId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const urls = await signedUrls(supabase, "purchase-files", [e.invoice_path]);
  const url = e.invoice_path ? urls.get(e.invoice_path) ?? null : null;
  const isPdf = !!e.invoice_path && /\.pdf($|\?)/i.test(e.invoice_path);
  const name = (sup?.name as string | undefined) ?? e.label;
  const today = todayISO();
  const st = purchaseStatus(e, today, lang);
  const ttc = Number(e.amount_mad);
  const tva = vatOf(ttc, Number(e.vat_rate ?? 0));
  const rest = remainingOf(e);
  const due = dueOf(e);

  // Règlements : affectations du rapprochement, sinon la ligne du relevé reliée, sinon le paiement saisi.
  const allocRows = ((alloc as { data: unknown[] | null }).data ?? []) as { id: string; amount: number; bank_line_id: string; bank_lines: { op_date: string; label: string; account: string } | null }[];
  const allocated = new Set(allocRows.map((a) => a.bank_line_id));
  const payments: Payment[] = [
    ...allocRows.map((a) => ({ key: a.id, date: a.bank_lines?.op_date ?? null, label: a.bank_lines?.label ?? t("Opération bancaire", "عملية بنكية"), amount: Number(a.amount), how: a.bank_lines?.account === "especes" ? t("Espèces", "كاش") : t("Banque", "البنك") })),
    ...((lines ?? []) as { id: string; op_date: string; label: string; debit: number; account: string }[]).filter((l) => !allocated.has(l.id))
      .map((l) => ({ key: l.id, date: l.op_date, label: l.label, amount: Number(l.debit), how: l.account === "especes" ? t("Espèces", "كاش") : t("Banque", "البنك") })),
  ];
  if (!payments.length && Number(e.paid_mad) > 0) payments.push({ key: "saisi", date: e.paid_at ?? e.bank_date ?? null, label: e.bank_label ?? t("Paiement enregistré", "خلاص مسجل"), amount: Number(e.paid_mad), how: e.payment_method ?? (e.reconcile === "cash" ? t("Espèces", "كاش") : "—") });
  const missing = !e.invoice_path ? "aucun" as const : !url ? "introuvable" as const : undefined;

  const info = (
    <div className="space-y-4">
      <section className="card p-5">
        <p className="text-sm font-semibold text-ink-500">{t("Fournisseur", "المورد")}</p>
        <h1 className="mt-0.5 text-2xl font-bold leading-tight">
          {e.supplier_id ? <Link href={`/fournisseurs/${e.supplier_id}`} className="hover:underline">{name}</Link> : name}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2"><Badge tone={st.tone}>{st.label}</Badge>{!e.invoice_path && <Badge tone="clay">{t("Document manquant", "الوثيقة ناقصة")}</Badge>}</div>
        {ev && <Link href={`/evenements/${ev.id}?section=paiements`} className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 underline">{t("Événement", "الحفلة")} : {ev.name as string}{ev.event_date ? ` · ${formatDate(ev.event_date as string)}` : ""}</Link>}
        {/* Le reste à payer, en grand */}
        <div className="mt-5 rounded-2xl bg-sand-50 p-4 ring-1 ring-line">
          <p className="text-sm font-semibold text-ink-500">{t("Reste à payer", "الباقي للخلاص")}</p>
          <p className={`num mt-1 text-start text-3xl font-bold ${rest > 0 ? "text-clay-700" : "text-sage-700"}`}>{formatMAD(rest)}</p>
          <p className="num mt-1 text-start text-sm text-ink-500">{t("sur", "من")} {formatMAD(ttc)} TTC · {t("payé", "تخلص")} {formatMAD(Math.max(0, ttc - rest))}</p>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div><dt className="text-ink-400">{t("N° facture", "رقم الفاتورة")}</dt><dd className="font-semibold">{e.invoice_number ?? "—"}</dd></div>
          <div><dt className="text-ink-400">{t("Date", "التاريخ")}</dt><dd className="font-semibold">{e.invoice_date ? formatDate(e.invoice_date) : "—"}</dd></div>
          <div><dt className="text-ink-400">{t("Échéance", "الأجل")}</dt><dd className={`font-semibold ${st.key === "echue" ? "text-clay-700" : ""}`}>{formatDate(due)}{!e.due_date && <span className="block text-xs font-normal text-ink-400">{t("à réception", "عند الاستلام")}</span>}</dd></div>
          <div><dt className="text-ink-400">{t("Libellé", "الوصف")}</dt><dd className="font-semibold">{e.label}</dd></div>
          <div><dt className="text-ink-400">HT</dt><dd className="num text-start font-semibold">{formatMAD(ttc - tva)}</dd></div>
          <div><dt className="text-ink-400">TVA {e.vat_rate ? `${e.vat_rate} %` : ""}</dt><dd className="num text-start font-semibold">{formatMAD(tva)}</dd></div>
        </dl>
        {e.notes && <p className="mt-4 rounded-xl bg-sand-50 p-3 text-sm">{e.notes}</p>}
      </section>
      <section className="card overflow-hidden">
        <h2 className="border-b border-line px-5 py-3 text-base font-bold">{t("Règlements", "الخلاص")}</h2>
        {payments.length === 0 ? <p className="px-5 py-4 text-sm text-ink-500">{t("Aucun règlement enregistré.", "ما كاين حتى خلاص مسجل.")}{fin && rest > 0 && <> <Link href="/banque/rapprochement" className="link">{t("Rapprocher avec le relevé", "ربطيها مع الكشف")}</Link></>}</p> : (
          <ul className="divide-y divide-line">
            {payments.map((p) => (
              <li key={p.key} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0"><span className="block font-semibold">{p.date ? formatDate(p.date) : "—"} · {p.how}</span><span className="block truncate text-ink-500">{p.label}</span></span>
                <span className="num shrink-0 font-bold">{formatMAD(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );

  return (
    <>
      {/* Ordinateur : document à gauche, informations à droite */}
      <div className="hidden gap-6 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(340px,2fr)]">
        <div className="sticky top-24 h-[calc(100vh-8rem)]"><DocumentPane lang={lang} url={url} isPdf={isPdf} name={name} missingReason={missing} /></div>
        {info}
      </div>
      {/* Téléphone : l'essentiel, puis le document en plein écran */}
      <div className="space-y-4 lg:hidden">
        {info}
        <div className={url ? "sticky bottom-24 z-10" : ""}><DocumentButton lang={lang} url={url} isPdf={isPdf} name={name} missingReason={missing} /></div>
      </div>
    </>
  );
}
