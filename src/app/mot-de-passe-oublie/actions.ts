"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { str, type ActionResult } from "@/lib/action";

/** Envoie un email avec un lien pour choisir un nouveau mot de passe. */
export async function sendReset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const email = str(fd, "email")?.toLowerCase();
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) return { error: "Écrivez votre email." };
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/retour?suite=/profil?nouveau=1` });
  // Toujours le même message : on ne dit pas si l'email existe ou non.
  return { ok: "C'est envoyé. Ouvrez l'email reçu (regardez aussi dans « Spam ») et touchez le lien." };
}
