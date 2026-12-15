import Link from "next/link";
import { Landmark } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { DataTable } from "@/components/ui/data-table";
import { tableStateFromParams } from "@/lib/table-state";
import { buttonClass } from "@/components/ui/button";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { signedUrls } from "@/lib/storage";
import { vatOf } from "@/lib/suppliers";
import { getLang } from "@/lib/lang";
import { L } from "@/lib/l10n";
import { dueOf, PURCHASE_LIST_KEY, purchaseStatus, remainingOf, statusLabel, type PurchaseInvoice } from "@/lib/purchase-status";

export const metadata = { title: "Factures d'achat" };

const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "ماي", "يونيو", "يوليوز", "غشت", "شتنبر", "أكتوبر", "نونبر", "دجنبر"];
const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

/** Factures d'achat : fournisseur, n°, échéance, TTC, reste à payer et statut d'abord. Recherche et filtres gardés dans l'adresse. */
export default async function PurchaseInvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await requirePerm(["finance.view", "invoices.missing"]);
  const lang = await getLang();
  const t = L(lang);
  const today = todayISO();
  const thisYear = today.slice(0, 4);
  const annee = typeof sp.annee === "string" ? sp.annee : undefined;
  const year = annee === "tout" ? "tout" : annee && /^\d{4}$/.test(annee) ? annee : thisYear;
  const supabase = await createClient();
  let q = supabase.from("expenses").select("*").order("invoice_date", { ascending: false, nullsFirst: false }).limit(5000);
  if (year !== "tout") q = q.gte("invoice_date", `${year}-01-01`).lte("invoice_date", `${year}-12-31`);
  const [{ data }, { data: su }] = await Promise.all([q, supabase.from("suppliers").select("id, name")]);
  const list = (data ?? []) as PurchaseInvoice[];
  const names = new Map(((su ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const urls = await signedUrls(supabase, "purchase-files", list.map((e) => e.invoice_path));

  const rows = list.map((e) => {
    const ttc = Number(e.amount_mad);
    const tva = vatOf(ttc, Number(e.vat_rate ?? 0));
    const d = e.invoice_date ?? e.created_at.slice(0, 10);
    const st = purchaseStatus(e, today, lang);
    return {
      id: e.id,
      href: `/factures-achat/${e.id}`,
      view: e.invoice_path ? urls.get(e.invoice_path) ?? null : null,
      viewExternal: true,
      cells: {
        fournisseur: (e.supplier_id && names.get(e.supplier_id)) || e.label,
        numero: e.invoice_number ?? "—",
        echeance: dueOf(e),
        ttc, reste: remainingOf(e),
        statut: st.label,
        document: e.invoice_path ? t("Joint", "كاينة") : t("Manquant", "ناقصة"),
        date: d, mois: (lang === "ar" ? MONTHS_AR : MONTHS)[Number(d.slice(5, 7)) - 1], annee: d.slice(0, 4),
        releve: e.bank_date ? `${e.bank_date.slice(8, 10)}/${e.bank_date.slice(5, 7)} ${e.bank_label ?? ""}`.trim() : "",
        ht: Math.round((ttc - tva) * 100) / 100, tva,
        remarque: e.notes ?? "",
      },
      tones: { statut: st.tone, document: e.invoice_path ? "sage" : "clay" },
    };
  });
  const sum = (k: "ht" | "tva" | "ttc" | "reste") => rows.reduce((a, r) => a + Number(r.cells[k]), 0);
  const overdueLabel = statusLabel("echue", lang), missingLabel = t("Manquant", "ناقصة");
  const overdue = rows.filter((r) => r.cells.statut === overdueLabel).length;
  const noDoc = rows.filter((r) => r.cells.document === missingLabel).length;
  const years = Array.from({ length: Math.max(1, Number(thisYear) - 2024) }, (_, i) => String(Number(thisYear) - i));
  const keep = (y: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && (k === "q" || k.startsWith("f_"))) p.set(k, v);
    p.set("annee", y);
    return `/factures-achat?${p.toString()}`;
  };

  return (
    <>
      <PageHeader title={t("Factures d'achat", "فواتير الشراء")} subtitle={t("Factures fournisseurs, avec ce qui reste à payer. Touchez une ligne pour voir le document et les règlements.", "فواتير الموردين مع الباقي للخلاص. ضغطي على سطر باش تشوفي الوثيقة والخلاص.")}
        actions={s.can("finance.view") ? <Link href="/banque/rapprochement" className={buttonClass("secondary", "md")}><Landmark className="h-4 w-4" /> {t("Rapprochement bancaire", "مطابقة البنك")}</Link> : undefined} />
      <nav aria-label={t("Année", "العام")} className="mb-4 flex flex-wrap gap-2">
        {[...years, "tout"].map((y) => (
          <Link key={y} href={keep(y)} aria-current={y === year ? "page" : undefined}
            className={`grid min-h-tap place-items-center rounded-full px-4 text-base font-semibold ring-1 ${y === year ? "bg-charcoal text-white ring-charcoal" : "bg-paper text-ink ring-line"}`}>{y === "tout" ? t("Tout", "الكل") : y}</Link>
        ))}
      </nav>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("Total TTC", "المجموع TTC")} value={formatMAD(sum("ttc"))} hint={`HT ${formatMAD(sum("ht"))} · TVA ${formatMAD(sum("tva"))}`} />
        <Stat label={t("Reste à payer", "الباقي للخلاص")} value={formatMAD(sum("reste"))} tone="clay" />
        <Stat label={t("Factures échues", "فات الأجل")} value={overdue} tone={overdue ? "clay" : "sage"} href={`/factures-achat?annee=${year}&f_statut=${encodeURIComponent(overdueLabel)}`} />
        <Stat label={t("Document manquant", "الوثيقة ناقصة")} value={noDoc} tone={noDoc ? "clay" : "sage"} href={`/factures-achat?annee=${year}&f_document=${encodeURIComponent(missingLabel)}`} />
      </div>
      <div className="mb-8">
        <DataTable lang={lang} exportName={`factures-achat-${year}`} empty={t("Aucune facture d'achat avec ces filtres.", "ما كاين حتى فاتورة بهاد الفلاتر.")}
          initial={tableStateFromParams(sp)} syncUrl storageKey={PURCHASE_LIST_KEY} filtersOpen
          columns={[
            { key: "fournisseur", label: t("Fournisseur", "المورد"), filter: "select" },
            { key: "numero", label: t("N° facture", "رقم الفاتورة"), filter: "text" },
            { key: "echeance", label: t("Échéance", "الأجل"), type: "date" },
            { key: "ttc", label: "TTC", type: "money", sum: true },
            { key: "reste", label: t("Reste à payer", "الباقي للخلاص"), type: "money", sum: true },
            { key: "statut", label: t("Statut", "الحالة"), type: "badge", filter: "select" },
            { key: "document", label: t("Document", "الوثيقة"), type: "badge", filter: "select", hidden: true },
            { key: "date", label: t("Date facture", "تاريخ الفاتورة"), type: "date", hidden: true },
            { key: "mois", label: t("Mois", "الشهر"), filter: "select", hidden: true },
            { key: "annee", label: t("Année", "العام"), filter: "select", hidden: true },
            { key: "releve", label: t("Sur le relevé", "فالكشف"), hidden: true },
            { key: "ht", label: "HT", type: "money", sum: true, hidden: true },
            { key: "tva", label: "TVA", type: "money", sum: true, hidden: true },
            { key: "remarque", label: t("Remarque", "ملاحظة"), filter: "text", hidden: true },
          ]}
          rows={rows} groupBy={{ key: "fournisseur", title: `${t("Total par fournisseur", "المجموع حسب المورد")}${year === "tout" ? "" : ` : ${year}`}`, sortKey: "ttc" }} />
      </div>
    </>
  );
}
