"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, getKioskToken, isMobileRequest } from "@/lib/kiosk";
import type { PunchKind } from "@/lib/types";

export interface PunchResult {
  ok: boolean;
  error?: string;
  employee?: string;
  kind?: PunchKind;
  at?: string;
  status?: string;
  late_minutes?: number;
  worked_minutes?: number;
  overtime_minutes?: number;
  pause_left?: number;
}

const KINDS: PunchKind[] = ["arrivee", "sortie", "retour", "depart"];

const MOTIFS = ["pause", "achat", "deplacement", "visite_client", "autre"];

export async function kioskPunch(employeeId: string, pin: string, kind: PunchKind, motif?: string): Promise<PunchResult> {
  if (await isMobileRequest()) return { ok: false, error: "Le pointage est interdit depuis un téléphone." };
  const token = await getKioskToken();
  if (!token) return { ok: false, error: "Ce poste n'est pas enregistré comme kiosque." };
  if (!KINDS.includes(kind) || !/^[0-9]{4,6}$/.test(pin)) return { ok: false, error: "Saisie invalide." };
  if (kind === "sortie" && (!motif || !MOTIFS.includes(motif))) return { ok: false, error: "Choisissez le motif de la sortie." };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("kiosk_punch", {
    p_token: token, p_employee: employeeId, p_pin: pin, p_kind: kind, p_ip: await clientIp(), p_motif: kind === "sortie" ? motif : null,
  });
  if (error) return { ok: false, error: "Erreur d'enregistrement. Réessayez." };
  return data as PunchResult;
}

export async function kioskRefresh() {
  const token = await getKioskToken();
  if (!token) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("kiosk_employees", { p_token: token });
  if (error) return null;
  return data as { id: string; last_kind: PunchKind | null }[];
}

/** Erreur de bouton au kiosque : annule le dernier pointage (5 min max), avec le code PIN. */
export async function kioskUndo(employeeId: string, pin: string): Promise<{ ok: boolean; error?: string; last_kind?: PunchKind | null }> {
  const token = await getKioskToken();
  if (!token) return { ok: false, error: "Ce poste n'est pas enregistré comme kiosque." };
  if (!/^[0-9]{4,6}$/.test(pin)) return { ok: false, error: "Tapez votre code PIN." };
  const { data, error } = await createAdminClient().rpc("kiosk_undo", { p_token: token, p_employee: employeeId, p_pin: pin });
  if (error) return { ok: false, error: "Erreur. Réessayez." };
  return data as { ok: boolean; error?: string; last_kind?: PunchKind | null };
}
