"use server";

import { createClient } from "@/lib/supabase/server";
import { str, type ActionResult } from "@/lib/action";

/** Deuxième étape de connexion : code à 6 chiffres de l'application d'authentification. */
export async function verifyLoginCode(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const code = (str(fd, "code") ?? "").replace(/\s/g, "");
  const next = str(fd, "suite");
  if (!/^\d{6}$/.test(code)) return { error: "Tapez les 6 chiffres." };
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp?.find((f) => f.status === "verified");
  if (!factor) return { redirect: "/" };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) return { error: "Code incorrect ou expiré. Réessayez avec le nouveau code." };
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return { redirect: safeNext };
}

export async function signOutFromCheck(): Promise<ActionResult> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return { redirect: "/connexion" };
}
