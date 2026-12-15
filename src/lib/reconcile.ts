import { remainingOf, type PurchaseInvoice } from "./purchase-status";

export type BankOp = { id: string; op_date: string; label: string; debit: number; supplier_id: string | null; expense_id: string | null; invoice_id: string | null; no_invoice: boolean };
export type Suggestion = { id: string; supplier: string; ref: string; date: string | null; ttc: number; rest: number; score: number; reasons: string[] };

const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const near = (a: number, b: number) => Math.abs(a - b) <= 0.05;
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Factures proposées pour une opération du relevé, avec la raison de chaque proposition :
 * même montant, montant HT (TVA payée en espèces), nom du fournisseur ou n° de facture dans le libellé, date proche.
 */
export function suggest(op: BankOp, remainingOp: number, invoices: PurchaseInvoice[], supplierName: (id: string | null) => string, lang: "fr" | "ar" = "fr"): Suggestion[] {
  const t = (fr: string, ar: string) => (lang === "ar" ? ar : fr);
  const label = norm(op.label);
  const words = (s: string) => norm(s).split(/[^A-Z0-9]+/).filter((w) => w.length >= 3 && !["SARL", "STE", "SOCIETE", "STEE", "ETS", "AND", "THE", "DES", "LES"].includes(w));
  const out: Suggestion[] = [];
  for (const e of invoices) {
    const rest = remainingOf(e);
    if (rest <= 0) continue;
    const ttc = Number(e.amount_mad);
    const ht = e.vat_rate ? Math.round((ttc / (1 + Number(e.vat_rate) / 100)) * 100) / 100 : null;
    const name = supplierName(e.supplier_id) || e.label;
    const reasons: string[] = [];
    let score = 0;
    if (near(rest, remainingOp) || near(ttc, remainingOp)) { score += 50; reasons.push(t("Même montant que l'opération", "نفس المبلغ ديال العملية")); }
    else if (ht && near(ht, remainingOp)) { score += 35; reasons.push(t("Montant = HT de la facture (TVA payée à part)", "المبلغ = HT ديال الفاتورة (TVA تخلصات بوحدها)")); }
    else if (rest < remainingOp) { score += 5; }
    if (op.supplier_id && op.supplier_id === e.supplier_id) { score += 30; reasons.push(t("Fournisseur déjà relié à cette opération", "المورد مربوط من قبل بهاد العملية")); }
    else if (words(name).some((w) => label.includes(w))) { score += 30; reasons.push(t(`« ${name} » apparaît dans le libellé`, `« ${name} » كاين فالوصف`)); }
    if (e.invoice_number && e.invoice_number.length >= 3 && label.replace(/\s/g, "").includes(norm(e.invoice_number).replace(/\s/g, ""))) { score += 40; reasons.push(t(`N° ${e.invoice_number} dans le libellé`, `الرقم ${e.invoice_number} كاين فالوصف`)); }
    if (e.invoice_date) {
      const d = days(op.op_date, e.invoice_date);
      if (d >= 0 && d <= 45) { score += d <= 10 ? 12 : 6; reasons.push(t(`Facture du ${fr(e.invoice_date)}, ${d} jour${d > 1 ? "s" : ""} avant`, `فاتورة ${fr(e.invoice_date)}، ${d} يوم قبل`)); }
      else if (d < -7) score -= 10;
    }
    if (score >= 30) out.push({ id: e.id, supplier: name, ref: e.invoice_number ?? e.label, date: e.invoice_date, ttc, rest, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 8);
}
