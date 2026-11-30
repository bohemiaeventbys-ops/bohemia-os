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

/** Photos des formules et activités (reprises du site Bohemia Birthdays), dans public/formules/. */
const FORMULA_PHOTOS: Record<string, string[]> = {
  "bb-toboggan": ["gblanc3.jpg", "gblanc4.jpg"],
  "bb-basket": ["basket1.jpg"],
  "bb-tramp": ["tramp1.jpg"],
  "bb-chateau": ["gblanc1.jpg", "chateau1.jpg", "gblanc2.jpg"],
  "bb-parcours": ["parcoursG.jpg"],
  "bb-tobcoul": ["parcours1.jpg", "parcours2.jpg"],
  "bb-perlage": ["perlage1.jpg"],
  "bb-recyc": ["recyc1.jpg"],
  "bb-diy": ["diy1.jpg", "diy2.jpg"],
  "bb-pacry": ["pacry1.jpg"],
  "bb-peau": ["peau1.jpg"],
  "bb-pbtable": ["pboard1.jpg"],
  "bb-pbmur": ["pboard2.jpg"],
  "bb-bhouse": ["bhouse1.jpg", "bhouse2.jpg"],
  "bb-tir": ["tir1.jpg"],
  "bb-mascot": ["mascot1.jpg", "mascot2.jpg", "mascot3.jpg", "mascot4.jpg", "mascot5.jpg", "mascot6.jpg", "mascot7.jpg", "mascot8.jpg", "mascot9.jpg", "mascot10.jpg", "mascot11.jpg"],
  "bb-noel": ["noel3.jpg"],
  "bb-noelch": ["noel1.jpg"],
  "bb-jongl": ["jongl1.jpg", "noel2.jpg"],
  "bb-percu": ["percu1.jpg"],
  "bb-spider": ["spider1.jpg"],
  "bb-giant": ["giant1.jpg", "giant2.jpg"],
  "bb-magic": ["magic1.jpg"],
  "bb-jdance": ["jdance1.jpg"],
  "bb-karaoke": ["karaoke1.jpg"],
  "bb-bubble": ["bubble1.jpg"],
  "bb-makeup": ["makeup1.jpg"],
  "bb-dj": ["dj1.jpg"],
  "bb-clown": ["clown1.jpg"],
  "bb-pinv": ["pinata1.jpg", "pinata2.jpg"],
  "bb-batman": ["batman1.jpg"],
  "bb-sparkle": ["pk_sparkle_setup.jpg", "pk_sparkle_cake.jpg", "pk_paper.jpg"],
  "bb-midway": ["pk_midway_setup.jpg", "pk_midway_cake.jpg", "pk_paper.jpg"],
  "bb-prestige": ["pk_prestige_setup.jpg", "pk_prestige_cake.jpg", "pk_paper.jpg"],
};
export function formulaPhotos(code: string | null | undefined): string[] {
  return (code ? FORMULA_PHOTOS[code] ?? [] : []).map((f) => `/formules/${f}`);
}

/** Formules anniversaire sans prix (visible par toute l'équipe). Vide si la mise à jour n'est pas installée. */
export async function loadFormulaPacks(supabase: { rpc: (fn: string) => PromiseLike<{ data: unknown }> }) {
  const { data } = await supabase.rpc("formula_packs");
  return (Array.isArray(data) ? data : []) as { id: string; code: string | null; name: string; description: string | null; included: { section: string; items: string[] }[]; made_by: string | null }[];
}
