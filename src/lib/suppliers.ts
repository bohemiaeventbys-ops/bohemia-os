import type { Tone } from "./labels";

export interface Supplier {
  id: string; name: string; kind: "fournisseur" | "prestataire" | "sous_traitant"; categories: string[];
  contact_name: string | null; phone: string | null; whatsapp: string | null; email: string | null; address: string | null;
  notes: string | null; rating: number | null; is_active: boolean; created_at: string;
  /** Caisse : peut-il nous remettre une facture ? et qui contacter pour la demander */
  can_invoice?: "oui" | "non" | "a_verifier" | null; invoice_contact?: string | null;
}
export const CAN_INVOICE: Record<"oui" | "non" | "a_verifier", { label: string; tone: "sage" | "neutral" | "ochre" }> = {
  oui: { label: "Oui", tone: "sage" }, non: { label: "Non", tone: "neutral" }, a_verifier: { label: "À vérifier", tone: "ochre" },
};
export interface EventService {
  id: string; event_id: string; supplier_id: string; description: string; service_date: string | null; service_time: string | null;
  status: "a_reserver" | "reserve" | "confirme" | "realise" | "annule"; notes: string | null; created_at: string;
}
/** Article proposé par un prestataire (cake design, pop-cakes…). Les prix sont à part (Direction / finance). */
export interface SupplierProduct { id: string; supplier_id: string; category: string | null; name: string; unit: string; is_active: boolean; sort_order: number; description?: string | null }
export type PriceMode = "fixe" | "degressif" | "sur_devis";
export interface ProductPrice { product_id: string; cost_mad: number | null; price_mad: number | null; price_mode?: PriceMode | null; tier_from?: number | null; tier_cost?: number | null; tier_price?: number | null }
export const PRICE_MODES: Record<PriceMode, { label: string; help: string }> = {
  fixe: { label: "Prix fixe", help: "Toujours le même prix par pièce (ex. cupcake)." },
  degressif: { label: "Prix qui baisse avec la quantité", help: "Ex. cake : 55 DH la part, 50 DH au-delà de 20 parts." },
  sur_devis: { label: "Prix libre (on le tape à chaque fois)", help: "Ex. pièce montée : prix décidé avec le prestataire." },
};
/** Prix d'achat et de vente pour une quantité (même règle que la base). */
export function unitPrices(p: Partial<ProductPrice> | null | undefined, qty: number): { cost: number | null; price: number | null } {
  if (!p || p.price_mode === "sur_devis") return { cost: null, price: null };
  const tier = p.price_mode === "degressif" && p.tier_from != null && qty > Number(p.tier_from);
  const n = (v: number | null | undefined) => (v == null ? null : Number(v));
  return { cost: tier ? n(p.tier_cost ?? p.cost_mad) : n(p.cost_mad), price: tier ? n(p.tier_price ?? p.price_mad) : n(p.price_mad) };
}
export interface ServiceLine { id: string; event_id: string; service_id: string; product_id: string | null; label: string; qty: number; unit: string | null; note: string | null }
export interface LinePrice { line_id: string; event_id: string; unit_cost: number | null; unit_price: number | null }
/** Rubriques proposées pour les prestataires d'un événement */
export const SERVICE_CATEGORIES = ["Cake design", "Animation", "Gonflables", "Ateliers créatifs", "Animatrices", "Stand food", "Traiteur", "Structure", "Glace", "Boissons", "Photographe", "Son & lumière", "Fleurs", "Ballons"];
export const PRODUCT_UNITS = ["pièce", "part", "enfant", "personne", "forfait", "heure", "kg", "plateau", "stand"];

export interface Purchase {
  id: string; title: string; details: string | null; event_id: string | null; supplier_id: string | null; needed_by: string | null;
  status: "demande" | "validee" | "refusee" | "commandee" | "recue" | "annulee"; requested_by: string | null; decided_by: string | null;
  decided_at: string | null; decision_note: string | null; ordered_by: string | null; ordered_at: string | null; received_by: string | null;
  received_at: string | null; received_photo_path: string | null; created_at: string;
}
export interface PurchaseLine { id: string; request_id: string; label: string; qty: number; unit: string; stock_item_id: string | null; sort_order: number }
export interface Expense {
  id: string; event_id: string | null; supplier_id: string | null; service_id: string | null; purchase_id: string | null; label: string;
  amount_mad: number; paid_mad: number; due_date: string | null; paid_at: string | null; payment_method: string | null; created_at: string;
  invoice_path?: string | null; proof_path?: string | null; invoice_number?: string | null; invoice_date?: string | null; vat_rate?: number;
}
/** TVA contenue dans un montant TTC */
export const vatOf = (ttc: number, rate: number) => Math.round((ttc * rate) / (100 + rate) * 100) / 100;

export const SUPPLIER_KIND: Record<Supplier["kind"], { label: string; plural: string; tone: Tone }> = {
  fournisseur: { label: "Fournisseur", plural: "Fournisseurs", tone: "mist" },
  prestataire: { label: "Prestataire", plural: "Prestataires", tone: "rose" },
  sous_traitant: { label: "Sous-traitant", plural: "Sous-traitants", tone: "ochre" },
};
export const SUPPLIER_CATEGORIES = ["Cake design", "Stand food", "Structure", "Gonflables", "Glace", "Moquette", "Animation", "Imprimerie", "Vinyle", "MDF", "Forex", "Polypro", "Bois", "Peinture", "Tissus", "Fleurs", "Ballons", "Location de mobilier", "Son & lumière", "Traiteur", "Photographe", "Transport", "Menuiserie", "Quincaillerie"];
export const SERVICE_STATUS: Record<EventService["status"], { label: string; tone: Tone }> = {
  a_reserver: { label: "À réserver", tone: "clay" },
  reserve: { label: "Réservé", tone: "ochre" },
  confirme: { label: "Confirmé", tone: "sage" },
  realise: { label: "Réalisé", tone: "ink" },
  annule: { label: "Annulé", tone: "neutral" },
};
export const PURCHASE_STATUS: Record<Purchase["status"], { label: string; tone: Tone }> = {
  demande: { label: "À valider", tone: "ochre" },
  validee: { label: "Validé : à commander", tone: "mist" },
  refusee: { label: "Refusé", tone: "clay" },
  commandee: { label: "Commandé : à recevoir", tone: "plum" },
  recue: { label: "Reçu", tone: "sage" },
  annulee: { label: "Annulé", tone: "neutral" },
};

/** Lien WhatsApp à partir d'un numéro marocain (06…, 07…, +212…) */
export function waLink(n: string | null | undefined) {
  if (!n) return null;
  let d = n.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "212" + d.slice(1);
  return `https://wa.me/${d}`;
}
export function telLink(n: string | null | undefined) {
  return n ? `tel:${n.replace(/[^\d+]/g, "")}` : null;
}

export const PURCHASE_BUCKET = "purchase-files";
export const PURCHASE_UNITS = ["pièce", "m", "m²", "kg", "litre", "rouleau", "plaque", "boîte", "lot"];

/** « 24 pièces », « 3 rouleaux », « 6 m » */
export function qtyUnit(qty: number, unit: string) {
  const n = Number(qty);
  if (n <= 1 || /^(m|m²|kg)$/.test(unit) || unit.endsWith("s") || unit.endsWith("x")) return `${n} ${unit}`;
  return `${n} ${unit.endsWith("eau") ? unit + "x" : unit + "s"}`;
}

/** Fourrages proposés pour les gâteaux */
export const CAKE_FILLINGS = ["Vanille", "Chocolat", "Praliné", "Citron", "Fruits rouges"];
export const CAKE_CANDLES = ["Bougies", "Flammes", "Bougies + flammes", "Sans bougie"];
/** Gâteau ou pièce montée : on demande le thème et le fourrage */
export function isCake(p: { name: string; unit?: string | null }): boolean {
  return /g[aâ]teau|pi[eè]ce mont[ée]e|cake design/i.test(p.name) || p.unit === "part";
}
