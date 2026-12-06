"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp } from "@/lib/kiosk";
import type { PunchKind } from "@/lib/types";

const KINDS: PunchKind[] = ["arrivee", "sortie", "retour", "depart"];
const MOTIFS = ["pause", "achat", "deplacement", "visite_client", "autre"];

/** Pointage depuis l'accueil (téléphone ou ordinateur) : la personne connectée, sur le wifi du bureau seulement. */
export async function selfPunch(kind: PunchKind, motif?: string): Promise<{ ok: boolean; error?: string; at?: string }> {
  const s = await requireSession();
  if (!KINDS.includes(kind)) return { ok: false, error: "Action invalide." };
  if (kind === "sortie" && (!motif || !MOTIFS.includes(motif))) return { ok: false, error: "Choisissez le motif de la sortie." };
  const { data, error } = await createAdminClient().rpc("self_punch", {
    p_employee: s.employee.id, p_kind: kind, p_ip: await clientIp(), p_motif: kind === "sortie" ? motif : null,
  });
  if (error) return { ok: false, error: "Erreur d'enregistrement. Réessayez." };
  revalidatePath("/semaine");
  revalidatePath("/pointage");
  return data as { ok: boolean; error?: string; at?: string };
}
