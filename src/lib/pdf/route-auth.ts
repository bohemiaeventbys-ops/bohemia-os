import "server-only";
import { headers } from "next/headers";
import { getSession, type Session } from "@/lib/auth";

/** Droits vérifiés côté serveur pour chaque PDF ou export, y compris par lien direct. */
export async function pdfGuard(perms: string[]): Promise<{ s: Session } | { error: Response }> {
  const s = await getSession();
  if (!s) return { error: new Response("Connexion requise", { status: 401 }) };
  if (!perms.some((p) => s.can(p))) return { error: new Response("Accès refusé : ce document n'est pas autorisé pour votre profil.", { status: 403 }) };
  return { s };
}

export async function requestOrigin() {
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}
