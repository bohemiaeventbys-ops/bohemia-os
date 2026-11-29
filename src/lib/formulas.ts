/** Formules toutes prêtes (Bohemia Birthdays…) : calcul du prix de vente HT selon le nombre d'enfants / de personnes. */
export type Pricing =
  | { mode: "paliers"; prices: Record<string, number>; extra: number }
  | { mode: "forfait"; price: number; from?: boolean }
  | { mode: "par_enfant"; price: number }
  | { mode: "stand"; base: number; min: number; per_pers: number }
  | { mode: "sur_mesure" };
export interface Formula {
  id: string; code: string | null; category: string; name: string; description: string | null;
  included: { section: string; items: string[] }[]; pricing: Pricing; made_by: string | null; supplier_id: string | null; sort_order: number; is_active: boolean;
}
export const FORMULA_CATEGORIES = ["Formules anniversaire", "Options", "Animation", "Gonflables et jeux", "Stands", "Ateliers créatifs"];

/** Ligne de devis pour une formule : quantité, prix unitaire HT et détail */
export function formulaLine(f: Formula, kids: number, guests: number, qty = 1): { qty: number; unit: number; details: string } | null {
  const p = f.pricing;
  switch (p.mode) {
    case "paliers": {
      const tiers = Object.keys(p.prices).map(Number).sort((a, b) => a - b);
      const top = tiers[tiers.length - 1];
      const tier = tiers.find((t) => kids <= t);
      const unit = tier !== undefined ? p.prices[String(tier)] : p.prices[String(top)] + (kids - top) * p.extra;
      const inc = (f.included ?? []).map((s) => `${s.section} : ${s.items.join(", ")}`).join("\n");
      return { qty: 1, unit, details: `${kids} enfants${tier !== undefined && tier !== kids ? ` (tarif ${tier})` : ""}\n${inc}` };
    }
    case "forfait": return { qty: Math.max(1, qty), unit: p.price, details: f.description ?? "" };
    case "par_enfant": return { qty: Math.max(1, kids), unit: p.price, details: `${kids} enfants · ${f.description ?? ""}` };
    case "stand": {
      const n = Math.max(p.min, guests);
      return { qty: 1, unit: p.base + (n - p.min) * p.per_pers, details: `Pour ${n} personnes · ${f.description ?? ""}` };
    }
    default: return null;
  }
}

/** Texte court du prix pour les listes */
export function priceText(p: Pricing): string {
  const n = (v: number) => new Intl.NumberFormat("fr-FR").format(v).replace(/ | /g, " ");
  switch (p.mode) {
    case "paliers": return Object.entries(p.prices).map(([k, v]) => `${k} enf. ${n(v)}`).join(" · ") + ` · +${n(p.extra)}/enfant`;
    case "forfait": return `${p.from ? "à partir de " : ""}${n(p.price)} DH`;
    case "par_enfant": return `${n(p.price)} DH / enfant`;
    case "stand": return `${n(p.base)} DH (${p.min} pers.) + ${n(p.per_pers)} DH / pers.`;
    default: return "Sur devis";
  }
}
