"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, networkKey } from "@/lib/kiosk";
import type { PunchKind } from "@/lib/types";

const KINDS: PunchKind[] = ["arrivee", "sortie", "retour", "depart"];
const MOTIFS = ["pause", "achat", "deplacement", "visite_client", "autre"];

/** Pointage depuis l'accueil (téléphone ou ordinateur) : la personne connectée, sur le wifi du bureau seulement. */
export async function selfPunch(kind: PunchKind, motif?: string): Promise<{ ok: boolean; error?: string; at?: string }> {
  const s = await requireSession();
  if (!KINDS.includes(kind)) return { ok: false, error: "Action invalide." };
  if (kind === "sortie" && (!motif || !MOTIFS.includes(motif))) return { ok: false, error: "Choisissez le motif de la sortie." };
  const admin = createAdminClient();
  const ip = await clientIp();
  const punch = () => admin.rpc("self_punch", { p_employee: s.employee.id, p_kind: kind, p_ip: ip, p_motif: kind === "sortie" ? motif : null });
  let { data, error } = await punch();
  if (error) return { ok: false, error: "Erreur d'enregistrement. Réessayez." };
  let res = data as { ok: boolean; error?: string; at?: string; wifiWaiting?: boolean };
  // Wifi pas reconnu (l'adresse du bureau change souvent) : on demande l'ajout tout de suite.
  // Dès que 2 collègues le demandent, le wifi est ajouté tout seul et le pointage passe.
  if (!res.ok && ip && /wifi/i.test(res.error ?? "")) {
    const { data: w } = await admin.rpc("wifi_request", { p_employee: s.employee.id, p_network: ip });
    const wr = (w ?? {}) as { accepted?: boolean; waiting?: boolean };
    if (wr.accepted) {
      ({ data, error } = await punch());
      if (error) return { ok: false, error: "Erreur d'enregistrement. Réessayez." };
      res = data as typeof res;
    } else if (wr.waiting) {
      res = { ok: false, wifiWaiting: true, error: "Wifi du bureau pas encore reconnu. Demandez à un collègue au bureau d'appuyer aussi sur « Pointer » : le wifi sera ajouté tout seul, puis réessayez." };
    }
  }
  revalidatePath("/semaine");
  revalidatePath("/pointage");
  return res;
}

/** Au bureau mais wifi pas reconnu : demande d'ajout de ce wifi, envoyée à la propriétaire pour accord. */
export async function requestOfficeWifi(): Promise<{ ok: boolean; error?: string; already?: boolean; accepted?: boolean }> {
  const s = await requireSession();
  const { data, error } = await createAdminClient().rpc("wifi_request", { p_employee: s.employee.id, p_network: await clientIp() });
  if (error) return { ok: false, error: "Erreur d'envoi. Réessayez." };
  return data as { ok: boolean; error?: string; already?: boolean; accepted?: boolean };
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

/** Le même wifi a deux adresses (IPv4 et IPv6) : un ordinateur passe par l'une, un autre par l'autre.
 *  Quand un appareil DÉJÀ reconnu au bureau ouvre l'appli, on ajoute toute seule l'autre adresse de ce wifi :
 *  ainsi tous les ordinateurs du même wifi peuvent pointer. Rien n'est ajouté depuis un réseau inconnu. */
export async function learnOfficeNetworks(v4: string | null, v6: string | null): Promise<{ added: number }> {
  await requireSession();
  const here = await clientIp();
  if (!here) return { added: 0 };
  const admin = createAdminClient();
  const { data } = await admin.from("company_settings").select("id, office_ips").limit(1).maybeSingle();
  const ips = (data?.office_ips ?? []) as string[];
  if (!data || !ips.includes(here)) return { added: 0 };
  const extra = [v4 && IPV4.test(v4) ? networkKey(v4) : null, v6 && IPV6.test(v6) && v6.includes(":") ? networkKey(v6) : null]
    .filter((k): k is string => !!k && !ips.includes(k));
  if (!extra.length) return { added: 0 };
  await admin.from("company_settings").update({ office_ips: [...ips, ...extra] }).eq("id", data.id);
  return { added: extra.length };
}

/** Erreur de bouton : annule MON dernier pointage du jour, seulement dans les 5 minutes (tracé). */
export async function selfUndo(): Promise<{ ok: boolean; error?: string }> {
  const s = await requireSession();
  const { data, error } = await createAdminClient().rpc("punch_undo", { p_employee: s.employee.id });
  if (error) return { ok: false, error: "Erreur. Réessayez." };
  revalidatePath("/semaine");
  revalidatePath("/pointage");
  return data as { ok: boolean; error?: string };
}
