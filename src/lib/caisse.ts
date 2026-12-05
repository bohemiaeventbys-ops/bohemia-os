import type { Lang } from "./i18n";
import type { Tone } from "./labels";

/** Caisse espèces : types, libellés français / arabe, aides communes. */
export const CASH_BUCKET = "caisse";

export type CashKind = "client" | "depense" | "remboursement" | "avance" | "retour_avance" | "retrait_banque" | "depot_banque" | "autre_entree" | "autre_sortie";
export type InvoiceStatus = "a_demander" | "demandee" | "recue" | "sans_facture" | "a_verifier";
export type AttachmentKind = "ticket" | "facture" | "bon_livraison" | "recu" | "bordereau" | "justificatif" | "autre";

export interface CashRegister { id: string; name: string; company_name: string; activities: string[]; opening_balance: number; opening_date: string | null; is_active: boolean }
export interface CashLine {
  id: string; reference: string; doc_number: string | null; kind: CashKind; direction: "entree" | "sortie"; status: "brouillon" | "definitif" | "annule";
  op_date: string; amount: number; motif: string; activity: string | null;
  client_id: string | null; client_name: string | null; supplier_id: string | null; supplier_name: string | null; event_id: string | null; event_name: string | null;
  employee_id: string | null; employee_name: string | null; beneficiary: string | null; client_payment_type: "acompte" | "solde" | null;
  payment_id: string | null; advance_id: string | null; advance_settled_at: string | null;
  invoice_status: InvoiceStatus | null; invoice_last_request: string | null; invoice_requests: number; no_invoice_reason: string | null; note: string | null;
  created_by: string | null; author_name: string | null; created_at: string; posted_at: string | null; attachments: number; attachment_kinds: string[]; open_correction: boolean;
}
export interface FormOptions {
  clients: { id: string; name: string }[];
  suppliers: { id: string; name: string; can_invoice: "oui" | "non" | "a_verifier"; invoice_contact: string | null }[];
  events: { id: string; name: string; date: string; client_id: string | null }[];
  employees: { id: string; name: string }[];
  advances: { id: string; reference: string; amount: number; date: string; employee: string | null; returned: number }[];
}

export const ENTRY_KINDS: CashKind[] = ["client", "retour_avance", "retrait_banque", "autre_entree"];
export const EXIT_KINDS: CashKind[] = ["depense", "avance", "remboursement", "depot_banque", "autre_sortie"];
export const TRANSFER_KINDS: CashKind[] = ["retrait_banque", "depot_banque"];
export const isTransfer = (k: CashKind) => TRANSFER_KINDS.includes(k);
/** Mouvements pour lesquels on attend une pièce (ticket, facture, bordereau…). */
export const needsProof = (l: Pick<CashLine, "kind" | "status" | "attachments">) =>
  l.status === "definitif" && l.attachments === 0 && ["depense", "remboursement", "avance", "retrait_banque", "depot_banque"].includes(l.kind);

const fr = {
  title: "Caisse espèces",
  balance: "Solde", entries: "Entrées", exits: "Sorties", toComplete: "Justificatifs à compléter",
  newEntry: "Entrée d'espèces", newExit: "Sortie d'espèces", count: "Compter la caisse", invoices: "Factures à récupérer", settings: "Réglages caisse",
  export: "Export Excel (CSV)", zip: "Pièces pour le comptable (ZIP)",
  journal: "Journal", period: "Période", from: "Du", to: "Au", activity: "Activité", all: "Toutes", show: "Afficher",
  draft: "Brouillon", posted: "Définitif", cancelled: "Annulé",
  date: "Date", amount: "Montant (DH)", motif: "Motif", reference: "Référence", author: "Saisi par",
  client: "Client", supplier: "Fournisseur", event: "Événement", employee: "Membre de l'équipe", beneficiary: "Bénéficiaire",
  deposit: "Acompte", balancePay: "Solde", paymentType: "Acompte ou solde",
  saveDraft: "Enregistrer en brouillon", savePost: "Enregistrer définitivement",
  postHint: "Définitif : le solde est mis à jour et seule la direction peut ensuite corriger.",
  files: "Ticket, facture, bon, reçu", addFiles: "Photo ou fichier", takePhoto: "Prendre une photo",
  noRegister: "Aucune caisse ne vous est attribuée. Demandez l'accès à la direction.",
  none: "Aucun mouvement sur cette période.",
  opening: "Solde d'ouverture", closing: "Solde de clôture",
  pdfReceipt: "Reçu PDF", pdfVoucher: "Bon de sortie PDF",
  edit: "Modifier le brouillon", post: "Enregistrer définitivement", delete: "Supprimer le brouillon",
  askCorrection: "Demander une correction", correctionReason: "Motif de la correction", correctionSent: "Demande envoyée à la direction.",
  correctionPending: "Correction demandée",
  invoice: "Facture", noInvoiceReason: "Pourquoi pas de facture ?",
  markRequested: "Noter la demande", attachInvoice: "Joindre la facture reçue", lastRequest: "Dernière demande",
  advanceReturn: "Retour de l'avance", changeReturned: "Monnaie rendue (DH)", nothingReturned: "Tout dépensé, rien rendu",
  counted: "Montant compté (DH)", expected: "Solde calculé", difference: "Écart", comment: "Commentaire",
  countSaved: "Comptage enregistré. Le solde ne change pas.", countHint: "Comptez les billets et pièces, puis tapez le total.",
  back: "Retour", open: "Ouvrir", ticket: "Ticket", seeTicket: "Voir la pièce",
  transfer: "Transfert banque ↔ caisse (hors chiffre d'affaires et charges)",
  reminderBanner: "Rappel de fin de semaine : des factures sont à récupérer.",
  candidates: "Paiement déjà enregistré ? Reliez-le pour éviter un doublon",
  newPayment: "Nouveau paiement (créé automatiquement)",
  suggested: "Proposé d'après la fiche fournisseur",
  historyTitle: "Historique",
  attachmentsTitle: "Pièces jointes",
  addAttachments: "Ajouter des pièces",
  uploading: "Envoi…", uploaded: "Envoyé",
  ofWithdrawals: "dont retraits banque", ofDeposits: "dont dépôts banque", notCounted: "non comptés dans le solde",
  noProof: "sans pièce", invoicesToGet: "facture(s) à récupérer", missingProof: "Pièce manquante", advanceOpen: "Avance en cours",
};
type Dict = typeof fr;
const ar: Dict = {
  title: "صندوق النقد",
  balance: "الرصيد", entries: "المداخيل", exits: "المصاريف", toComplete: "وثائق ناقصة",
  newEntry: "دخول نقدي", newExit: "خروج نقدي", count: "عدّ الصندوق", invoices: "فواتير يجب جلبها", settings: "إعدادات الصندوق",
  export: "تصدير Excel (CSV)", zip: "الوثائق للمحاسب (ZIP)",
  journal: "السجل", period: "الفترة", from: "من", to: "إلى", activity: "النشاط", all: "الكل", show: "عرض",
  draft: "مسودة", posted: "نهائي", cancelled: "ملغى",
  date: "التاريخ", amount: "المبلغ (درهم)", motif: "السبب", reference: "المرجع", author: "سجّله",
  client: "الزبون", supplier: "المزوّد", event: "الحفل", employee: "عضو الفريق", beneficiary: "المستفيد",
  deposit: "تسبيق", balancePay: "الباقي", paymentType: "تسبيق أو الباقي",
  saveDraft: "حفظ كمسودة", savePost: "حفظ نهائي",
  postHint: "نهائي: يتغير الرصيد، والإدارة وحدها تستطيع التصحيح بعد ذلك.",
  files: "تيكي، فاتورة، بون، وصل", addFiles: "صورة أو ملف", takePhoto: "التقط صورة",
  noRegister: "لا يوجد صندوق مخصص لك. اطلب الولوج من الإدارة.",
  none: "لا توجد حركات في هذه الفترة.",
  opening: "رصيد البداية", closing: "رصيد النهاية",
  pdfReceipt: "وصل PDF", pdfVoucher: "بون الخروج PDF",
  edit: "تعديل المسودة", post: "حفظ نهائي", delete: "حذف المسودة",
  askCorrection: "طلب تصحيح", correctionReason: "سبب التصحيح", correctionSent: "تم إرسال الطلب إلى الإدارة.",
  correctionPending: "تصحيح مطلوب",
  invoice: "الفاتورة", noInvoiceReason: "لماذا لا توجد فاتورة؟",
  markRequested: "سجّل الطلب", attachInvoice: "أرفق الفاتورة المستلمة", lastRequest: "آخر طلب",
  advanceReturn: "رجوع التسبيق", changeReturned: "الصرف المرجوع (درهم)", nothingReturned: "صُرف كله، لا شيء مرجوع",
  counted: "المبلغ المعدود (درهم)", expected: "الرصيد المحسوب", difference: "الفرق", comment: "ملاحظة",
  countSaved: "تم حفظ العدّ. الرصيد لا يتغير.", countHint: "عدّ الأوراق والقطع، ثم اكتب المجموع.",
  back: "رجوع", open: "فتح", ticket: "تيكي", seeTicket: "عرض الوثيقة",
  transfer: "تحويل بين البنك والصندوق (خارج رقم المعاملات والمصاريف)",
  reminderBanner: "تذكير آخر الأسبوع: فواتير يجب جلبها.",
  candidates: "الدفعة مسجلة من قبل؟ اربطها لتفادي التكرار",
  newPayment: "دفعة جديدة (تُنشأ تلقائيا)",
  suggested: "مقترح حسب بطاقة المزوّد",
  historyTitle: "السجل التاريخي",
  attachmentsTitle: "المرفقات",
  addAttachments: "إضافة وثائق",
  uploading: "جاري الإرسال…", uploaded: "تم الإرسال",
  ofWithdrawals: "منها سحب من البنك", ofDeposits: "منها إيداع في البنك", notCounted: "غير محسوبة في الرصيد",
  noProof: "بدون وثيقة", invoicesToGet: "فاتورة يجب جلبها", missingProof: "وثيقة ناقصة", advanceOpen: "تسبيق جاري",
};
export const cashT = (lang: Lang): Dict => (lang === "ar" ? ar : fr);

export const KIND: Record<CashKind, { fr: string; ar: string; hint: string; tone: Tone }> = {
  client: { fr: "Acompte ou solde client", ar: "تسبيق أو باقي زبون", hint: "Reçu numéroté, relié au dossier", tone: "sage" },
  retour_avance: { fr: "Retour d'avance (monnaie rendue)", ar: "رجوع تسبيق (الصرف)", hint: "Seulement la monnaie rendue", tone: "teal" },
  retrait_banque: { fr: "Retrait bancaire", ar: "سحب من البنك", hint: "Transfert banque → caisse", tone: "mist" },
  autre_entree: { fr: "Autre entrée", ar: "دخول آخر", hint: "Préciser le motif", tone: "neutral" },
  depense: { fr: "Dépense / achat", ar: "مصروف / شراء", hint: "Payé maintenant, ticket ou facture après si besoin", tone: "clay" },
  avance: { fr: "Avance à l'équipe", ar: "تسبيق لعضو الفريق", hint: "Argent remis à un membre de l'équipe", tone: "ochre" },
  remboursement: { fr: "Remboursement", ar: "استرجاع مبلغ", hint: "Client, membre de l'équipe ou autre", tone: "plum" },
  depot_banque: { fr: "Dépôt bancaire", ar: "إيداع في البنك", hint: "Transfert caisse → banque", tone: "mist" },
  autre_sortie: { fr: "Autre sortie", ar: "خروج آخر", hint: "Préciser le motif", tone: "neutral" },
};

export const INVOICE: Record<InvoiceStatus, { fr: string; ar: string; tone: Tone; help: string }> = {
  a_demander: { fr: "Facture à demander", ar: "فاتورة يجب طلبها", tone: "clay", help: "Le fournisseur peut fournir une facture, la demande reste à faire." },
  demandee: { fr: "Facture demandée", ar: "فاتورة مطلوبة", tone: "ochre", help: "Demandée : reste dans les relances jusqu'à réception." },
  recue: { fr: "Facture reçue", ar: "فاتورة مستلمة", tone: "sage", help: "Jointe à la dépense : plus de relance." },
  sans_facture: { fr: "Sans facture disponible", ar: "بدون فاتورة", tone: "neutral", help: "On garde le motif et les pièces disponibles." },
  a_verifier: { fr: "À vérifier", ar: "يجب التحقق", tone: "mist", help: "Confirmer si le fournisseur peut fournir une facture." },
};

export const ATTACH: Record<AttachmentKind, { fr: string; ar: string }> = {
  ticket: { fr: "Ticket de caisse", ar: "تيكي" },
  facture: { fr: "Facture", ar: "فاتورة" },
  bon_livraison: { fr: "Bon de livraison", ar: "بون التسليم" },
  recu: { fr: "Reçu", ar: "وصل" },
  bordereau: { fr: "Bordereau bancaire", ar: "وصل البنك" },
  justificatif: { fr: "Justificatif", ar: "وثيقة إثبات" },
  autre: { fr: "Autre", ar: "أخرى" },
};

export const STATUS_TONE: Record<CashLine["status"], Tone> = { brouillon: "ochre", definitif: "sage", annule: "neutral" };

export const kindLabel = (k: CashKind, lang: Lang) => (lang === "ar" ? KIND[k].ar : KIND[k].fr);
export const invoiceLabel = (k: InvoiceStatus, lang: Lang) => (lang === "ar" ? INVOICE[k].ar : INVOICE[k].fr);

/** « 1 250,50 » ou « 1250.5 » → 1250.5 */
export function parseAmount(v: string | null | undefined): number | null {
  if (!v) return null;
  const n = Number(v.replace(/\s| | /g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** Montant en DH avec 2 décimales : « 1 250,00 DH » */
export function dh(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === "") return "—";
  return `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v))} DH`;
}

/** Libellé de la contrepartie d'un mouvement (client, fournisseur, membre de l'équipe…). */
export function counterpart(l: Pick<CashLine, "client_name" | "supplier_name" | "employee_name" | "beneficiary">) {
  return l.client_name ?? l.supplier_name ?? l.employee_name ?? l.beneficiary ?? null;
}

export const SAFE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };
