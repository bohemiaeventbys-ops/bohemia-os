import type { Tone } from "./labels";

/** Une facture d'achat telle qu'on la lit dans « expenses ». */
export type PurchaseInvoice = {
  id: string; supplier_id: string | null; label: string; invoice_number: string | null; invoice_date: string | null; due_date: string | null;
  amount_mad: number; paid_mad: number; vat_rate: number | null; payment_method: string | null; paid_at: string | null;
  invoice_path: string | null; notes?: string | null; reconcile?: string | null; bank_date?: string | null; bank_label?: string | null; created_at: string;
};

/** Échéance : la date d'échéance saisie, sinon la date de la facture (payable à réception). */
export const dueOf = (e: Pick<PurchaseInvoice, "due_date" | "invoice_date" | "created_at">) => e.due_date ?? e.invoice_date ?? e.created_at.slice(0, 10);

/** Reste à payer : 0 si la facture est rapprochée (banque ou cash), sinon TTC − déjà payé. */
export function remainingOf(e: Pick<PurchaseInvoice, "reconcile" | "amount_mad" | "paid_mad">) {
  if (e.reconcile === "banque" || e.reconcile === "cash") return 0;
  return Math.max(0, Math.round((Number(e.amount_mad) - Number(e.paid_mad)) * 100) / 100);
}

const LABELS: Record<string, [string, string, Tone]> = {
  cash: ["Payée (cash)", "مخلصة (كاش)", "rose"],
  banque: ["Payée (banque)", "مخلصة (البنك)", "sage"],
  releve_attente: ["Relevé pas reçu", "الكشف ما وصلش", "neutral"],
  a_completer: ["À compléter avec facture", "خاصها الفاتورة", "mist"],
  echue: ["Échue", "فات الأجل", "clay"],
  partielle: ["Partiellement payée", "مخلصة شوية", "ochre"],
  a_payer: ["À payer", "خاصها تتخلص", "mist"],
};
export const statusLabel = (key: string, lang: "fr" | "ar" = "fr") => LABELS[key]?.[lang === "ar" ? 1 : 0] ?? key;

/** Statut lisible (texte + couleur) : la couleur n'est jamais seule. */
export function purchaseStatus(e: PurchaseInvoice, today: string, lang: "fr" | "ar" = "fr"): { key: string; label: string; tone: Tone } {
  const rest = remainingOf(e);
  const cash = e.reconcile === "cash" || (!e.reconcile && e.payment_method && /esp|cash/i.test(e.payment_method));
  const key = Number(e.amount_mad) > 0 && rest === 0 ? (cash ? "cash" : "banque")
    : e.reconcile === "releve_attente" ? "releve_attente"
    : e.reconcile === "a_completer" ? "a_completer"
    : dueOf(e) < today ? "echue"
    : Number(e.paid_mad) > 0 ? "partielle" : "a_payer";
  return { key, label: statusLabel(key, lang), tone: LABELS[key][2] };
}

/** Clé de mémoire de la liste filtrée (le bouton « Retour à la liste » d’une facture la relit). */
export const PURCHASE_LIST_KEY = "factures-achat:liste";
