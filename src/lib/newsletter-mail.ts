import "server-only";

/**
 * Service d'e-mail des NEWSLETTERS uniquement (aucun autre e-mail n'est envoyé par l'application).
 * Fournisseur : Resend (https://resend.com). À configurer dans Vercel :
 *   NEWSLETTER_RESEND_API_KEY  = clé API
 *   NEWSLETTER_FROM            = "Bohemia Events <news@votre-domaine.ma>" (domaine vérifié chez Resend)
 * Sans ces deux clés, l'envoi réel est désactivé (les campagnes de test fonctionnent quand même).
 */
export function mailConfigured() {
  return !!process.env.NEWSLETTER_RESEND_API_KEY?.trim() && !!process.env.NEWSLETTER_FROM?.trim();
}

export async function sendNewsletterMail(to: string, subject: string, html: string, text: string, unsubscribeUrl: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!mailConfigured()) return { ok: false, error: "Service d'e-mail non configuré" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.NEWSLETTER_RESEND_API_KEY!.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.NEWSLETTER_FROM!.trim(), to: [to], subject, html, text,
        headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }),
    });
    if (!r.ok) return { ok: false, error: `Refus du service (${r.status})` };
    return { ok: true };
  } catch {
    return { ok: false, error: "Service d'e-mail injoignable" };
  }
}
