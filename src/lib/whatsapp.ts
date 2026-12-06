/** Messages WhatsApp prêts à copier. Douae envoie elle-même ; l'application n'envoie rien. */

export type TemplateKey = "conception" | "design_a_valider" | "creneau_confirmer" | "creneau_modifier" | "suivi";

export const TEMPLATES: { key: TemplateKey; label: string; emoji: string; tone: string }[] = [
  { key: "conception", label: "Début de la conception", emoji: "🎨", tone: "bg-rose-600" },
  { key: "design_a_valider", label: "Design à valider", emoji: "✅", tone: "bg-plum-600" },
  { key: "creneau_confirmer", label: "Confirmer le créneau de livraison", emoji: "🚚", tone: "bg-teal-600" },
  { key: "creneau_modifier", label: "Modifier le créneau de livraison", emoji: "🕒", tone: "bg-mist-600" },
  { key: "suivi", label: "Lien de suivi du dossier", emoji: "🔗", tone: "bg-sage-600" },
];

export const TEMPLATE_LABEL: Record<string, string> = Object.fromEntries(TEMPLATES.map((t) => [t.key, t.label]));

export interface TemplateData {
  firstName: string | null;
  eventName: string;
  eventDate: string; // texte déjà formaté
  slot: string | null; // créneau de livraison, déjà formaté
  validationUrl: string | null;
  trackUrl: string;
  brand: "Bohemia Events" | "Bohemia Birthdays";
}

export function templateText(key: TemplateKey, d: TemplateData): string {
  const hi = `Bonjour${d.firstName ? ` ${d.firstName}` : ""},`;
  const sign = `\n\nL'équipe ${d.brand}`;
  switch (key) {
    case "conception":
      return `${hi}\nNous commençons la conception de votre décor pour « ${d.eventName} » (${d.eventDate}). Nous vous enverrons le design à valider très bientôt.\nSuivi de votre dossier : ${d.trackUrl}${sign}`;
    case "design_a_valider":
      return `${hi}\nVotre design pour « ${d.eventName} » est prêt. Merci de le regarder et de le valider ici : ${d.validationUrl ?? d.trackUrl}\nVous pouvez aussi nous répondre directement sur WhatsApp.${sign}`;
    case "creneau_confirmer":
      return `${hi}\nNous confirmons la livraison et l'installation pour « ${d.eventName} » : ${d.slot ?? d.eventDate}.\nMerci de nous confirmer que ce créneau vous convient.${sign}`;
    case "creneau_modifier":
      return `${hi}\nNous devons ajuster le créneau de livraison pour « ${d.eventName} ». Nouveau créneau proposé : ${d.slot ?? "à convenir"}.\nEst-ce que cela vous convient ?${sign}`;
    case "suivi":
      return `${hi}\nVoici le lien pour suivre votre dossier « ${d.eventName} » à tout moment, sans créer de compte : ${d.trackUrl}${sign}`;
  }
}

/** Numéro marocain → format international sans « + » (pour wa.me). */
export function waNumber(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) return d.slice(2);
  if (d.startsWith("212")) return d;
  if (d.startsWith("0") && d.length === 10) return `212${d.slice(1)}`;
  if (d.length === 9) return `212${d}`;
  return d;
}

export function waLink(phone: string | null | undefined, text: string): string {
  const n = waNumber(phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}

export const telLink = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;

export const CHANNEL_LABEL: Record<string, string> = { lien: "par le lien", whatsapp: "par WhatsApp", telephone: "par téléphone", sur_place: "sur place" };
