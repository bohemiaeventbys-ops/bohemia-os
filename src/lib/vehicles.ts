import "server-only";
import { createAdminClient } from "./supabase/admin";

export const VEHICLE_BUCKET = "vehicle-docs";
export interface Vehicle {
  id: string; name: string; plate: string | null; year: number | null; km: number | null; driver_id: string | null;
  insurance_until: string | null; tech_visit_last: string | null; tech_visit_next: string | null;
  oil_last: string | null; oil_last_km: number | null; oil_next: string | null; oil_next_km: number | null;
  notes: string | null; is_active: boolean; created_at: string;
}
export interface VehicleLog {
  id: string; vehicle_id: string; kind: keyof typeof LOG_KINDS; log_date: string; km: number | null; liters: number | null;
  description: string | null; file_path: string | null; created_by: string | null; created_at: string;
}
export const LOG_KINDS = {
  gasoil: { label: "Gasoil (Afriquia)", emoji: "⛽" },
  vidange: { label: "Vidange", emoji: "🛢️" },
  visite: { label: "Visite technique", emoji: "🔧" },
  reparation: { label: "Réparation", emoji: "🛠️" },
  assurance: { label: "Assurance", emoji: "📄" },
  autre: { label: "Autre", emoji: "📌" },
} as const;
export const VDOC_KINDS: Record<string, string> = {
  carte_grise: "Carte grise", assurance: "Assurance", visite: "Visite technique", autorisation: "Autorisation", vignette: "Vignette", autre: "Autre document",
};

/** Échéance : « dépassée », « bientôt » (15 jours) ou ok. */
export function dueState(date: string | null, today: string): "late" | "soon" | "ok" | "none" {
  if (!date) return "none";
  if (date < today) return "late";
  const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 15);
  return date <= d.toISOString().slice(0, 10) ? "soon" : "ok";
}

/** Documents d'un véhicule, avec un lien valable 1 heure. */
export async function listVehicleDocs(vehicleId: string) {
  try {
    const admin = createAdminClient();
    const { data } = await admin.storage.from(VEHICLE_BUCKET).list(`${vehicleId}/docs`, { sortBy: { column: "created_at", order: "desc" } });
    const files = (data ?? []).filter((f) => f.name && !f.name.startsWith("."));
    if (!files.length) return [];
    const paths = files.map((f) => `${vehicleId}/docs/${f.name}`);
    const { data: signed } = await admin.storage.from(VEHICLE_BUCKET).createSignedUrls(paths, 3600);
    return files.map((f, i) => ({ name: f.name, path: paths[i], kind: f.name.split("-")[0], label: VDOC_KINDS[f.name.split("-")[0]] ?? "Document", url: signed?.[i]?.signedUrl ?? null, date: (f.created_at ?? "").slice(0, 10) }));
  } catch {
    return [];
  }
}

export async function signVehicleFiles(paths: string[]) {
  if (!paths.length) return new Map<string, string>();
  const admin = createAdminClient();
  const { data } = await admin.storage.from(VEHICLE_BUCKET).createSignedUrls(paths, 3600);
  return new Map((data ?? []).map((d, i) => [paths[i], d.signedUrl ?? ""]));
}
