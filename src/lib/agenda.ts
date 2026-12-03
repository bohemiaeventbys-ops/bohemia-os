/** Agenda partagé : une couleur par sorte d'entrée (jamais de jaune) */
export const AGENDA_KINDS = ["rdv", "reperage", "achat", "livraison", "appel", "rappel", "note"] as const;
export type AgendaKind = (typeof AGENDA_KINDS)[number];

export const AGENDA_STYLE: Record<AgendaKind, { label: string; short: string; emoji: string; pill: string; color: string }> = {
  rdv: { label: "Rendez-vous", short: "RDV", emoji: "🤝", pill: "bg-mist-100 text-mist-700", color: "#3B6FC0" },
  reperage: { label: "Visite repérage", short: "REPÉRAGE", emoji: "📍", pill: "bg-teal-100 text-teal-700", color: "#17857C" },
  achat: { label: "Sortie achat", short: "ACHAT", emoji: "🛍️", pill: "bg-ochre-100 text-ochre-700", color: "#7452B8" },
  livraison: { label: "Livraison", short: "LIVRAISON", emoji: "🚚", pill: "bg-sage-100 text-sage-700", color: "#43903A" },
  appel: { label: "Appel", short: "APPEL", emoji: "📞", pill: "bg-plum-100 text-plum-700", color: "#5058C4" },
  rappel: { label: "Rappel", short: "RAPPEL", emoji: "⏰", pill: "bg-clay-100 text-clay-700", color: "#C4392C" },
  note: { label: "Note", short: "NOTE", emoji: "📝", pill: "bg-sand-200 text-ink-600", color: "#8D948F" },
};
