"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { logSensitive } from "@/lib/audit";

/** Étape 1 : crée la double vérification et renvoie le QR code à scanner avec l'application. */
export async function mfaStart(): Promise<{ ok: true; id: string; qr: string; secret: string } | { ok: false; error: string }> {
  await requireSession();
  const supabase = await createClient();
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id }); // essai précédent abandonné
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Bohemia ${new Date().toISOString().slice(0, 16)}` });
  if (error || !data) return { ok: false, error: "La double vérification n'est pas disponible pour le moment." };
  return { ok: true, id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** Étape 2 : le premier code tapé confirme que l'application est bien reliée. */
export async function mfaConfirm(factorId: string, code: string): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return { ok: false, error: "Tapez les 6 chiffres." };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: c });
  if (error) return { ok: false, error: "Code incorrect. Réessayez avec le nouveau code." };
  await logSensitive("2fa_activee", null, null);
  revalidatePath("/profil");
  return { ok: true };
}

/** Retirer la double vérification (il faut être passé par le code dans cette session). */
export async function mfaRemove(): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  const supabase = await createClient();
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") return { ok: false, error: "Reconnectez-vous avec votre code d'abord." };
  const { data } = await supabase.auth.mfa.listFactors();
  for (const f of data?.all ?? []) await supabase.auth.mfa.unenroll({ factorId: f.id });
  await logSensitive("2fa_retiree", null, null);
  revalidatePath("/profil");
  return { ok: true };
}
