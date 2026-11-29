import type { Tone } from "./labels";

export const PRINT_BUCKET = "print-files";

export interface PrintOrder {
  id: string; event_id: string; supplier_id: string | null; number: string | null; title: string | null;
  status: "a_preparer" | "envoye" | "pret" | "recupere" | "annule"; needed_by: string | null; notes: string | null; created_at: string;
}
export interface PrintLine {
  id?: string; order_id?: string; support: string; finish: string | null; width_cm: number | null; height_cm: number | null;
  qty: number; meters: number | null; note: string | null; sort_order?: number;
}
export interface PrintFile { id: string; order_id: string; path: string; preview_path: string | null; name: string | null; created_at: string }

export const PRINT_STATUS: Record<PrintOrder["status"], { label: string; tone: Tone }> = {
  a_preparer: { label: "À préparer", tone: "clay" },
  envoye: { label: "Envoyé à l'imprimerie", tone: "ochre" },
  pret: { label: "Prêt à récupérer", tone: "mist" },
  recupere: { label: "Récupéré", tone: "sage" },
  annule: { label: "Annulé", tone: "neutral" },
};
export const PRINT_NEXT: Partial<Record<PrintOrder["status"], PrintOrder["status"]>> = { a_preparer: "envoye", envoye: "pret", pret: "recupere" };

export const PRINT_SUPPORTS = ["Vinyle imprimé", "Vinyle découpé", "Vinyle transparent", "Bâche", "Forex", "Plexi", "MDF imprimé", "Papier / affiche", "Stickers", "Toile / tissu", "Kakémono / roll-up"];
export const PRINT_FINISHES = ["Laminé mat", "Laminé brillant", "Contrecollé sur forex", "Découpe à la forme", "Œillets", "Sans finition"];

/** Surface en m² d'une ligne (largeur × hauteur × quantité) */
export function areaM2(l: Pick<PrintLine, "width_cm" | "height_cm" | "qty">) {
  if (!l.width_cm || !l.height_cm) return null;
  return Math.round((Number(l.width_cm) * Number(l.height_cm) * Number(l.qty || 1)) / 100) / 100;
}
export const fmtNum = (n: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(n);
