/** Newsletters : rendu du message (aperçu et envoi), libellés. Aucun e-mail n'est envoyé hors de cet espace. */

export const BRANDS = { events: "Bohemia Events", birthdays: "Bohemia Birthdays" } as const;
export type Brand = keyof typeof BRANDS;
export const NL_STATUS: Record<string, { label: string; cls: string }> = {
  brouillon: { label: "Brouillon", cls: "bg-sand-100 text-ink-600" },
  a_valider: { label: "À valider", cls: "bg-plum-100 text-plum-700" },
  validee: { label: "Validée, prête", cls: "bg-teal-100 text-teal-700" },
  envoi: { label: "Envoi en cours", cls: "bg-mist-100 text-mist-700" },
  envoyee: { label: "Envoyée", cls: "bg-sage-600 text-white" },
  annulee: { label: "Annulée", cls: "bg-sand-100 text-ink-400" },
};
export const EVENT_TYPES_NL: Record<string, string> = {
  mariage: "Mariage", anniversaire: "Anniversaire", baby_shower: "Baby shower", bapteme: "Baptême", corporate: "Entreprise", ramadan: "Ramadan", autre: "Autre",
};
export const CONSENT_SOURCES = ["Formulaire en ligne", "Demande écrite de la cliente (WhatsApp)", "Salon / événement (fiche signée)", "Instagram (message de la cliente)", "Autre (préciser)"];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Texte simple → HTML d'e-mail sobre (paragraphes, liens cliquables). */
export function renderNewsletterHtml(k: { subject: string; body: string; brand: string }, opts: { firstName?: string | null; unsubscribeUrl: string }) {
  const brand = BRANDS[(k.brand as Brand) ?? "events"] ?? "Bohemia Events";
  const paras = k.body.replace(/\{prenom\}/gi, opts.firstName ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.55">${esc(p).replace(/\n/g, "<br>").replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" style="color:#E5399B">$1</a>')}</p>`).join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(k.subject)}</title></head>
<body style="margin:0;background:#F6F1EA;font-family:Arial,Helvetica,sans-serif;color:#2C2825">
<div style="max-width:600px;margin:0 auto;padding:24px">
<div style="text-align:center;padding:12px 0 20px"><div style="font-size:26px;letter-spacing:6px;font-weight:bold">BOHEMIA</div><div style="font-size:11px;letter-spacing:5px;color:#8a817c">${brand === "Bohemia Birthdays" ? "BIRTHDAYS" : "EVENTS"}</div></div>
<div style="background:#fff;border-radius:16px;padding:24px;border-top:6px solid #E5399B">${paras}</div>
<p style="font-size:12px;color:#8a817c;text-align:center;margin-top:20px">Vous recevez ce message parce que vous avez accepté de recevoir les nouvelles de ${brand}.<br>
<a href="${opts.unsubscribeUrl}" style="color:#8a817c">Se désabonner en un clic</a></p>
</div></body></html>`;
}

export function renderNewsletterText(k: { body: string }, opts: { firstName?: string | null; unsubscribeUrl: string }) {
  return `${k.body.replace(/\{prenom\}/gi, opts.firstName ?? "")}\n\n—\nSe désabonner : ${opts.unsubscribeUrl}`;
}
