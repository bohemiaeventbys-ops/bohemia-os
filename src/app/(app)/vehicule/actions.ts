"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { VEHICLE_BUCKET } from "@/lib/vehicles";

type R = { ok: true } | { ok: false; error: string };
const FUELS = ["Vide", "1/4", "1/2", "3/4", "Plein"];
const UUID = /^[0-9a-f-]{36}$/i;

async function savePhotos(fd: FormData, field: string, prefix: string) {
  const files = fd.getAll(field).filter((f): f is File => f instanceof File && f.size > 0 && f.type.startsWith("image/")).slice(0, 8);
  if (!files.length) return [];
  const admin = createAdminClient();
  const { data: b } = await admin.storage.getBucket(VEHICLE_BUCKET);
  if (!b) await admin.storage.createBucket(VEHICLE_BUCKET, { public: false, fileSizeLimit: 15 * 1024 * 1024 });
  const out: string[] = [];
  for (const [i, f] of files.entries()) {
    const path = `${prefix}-${field}-${i + 1}.jpg`;
    const { error } = await admin.storage.from(VEHICLE_BUCKET).upload(path, f, { contentType: f.type, upsert: true });
    if (error) throw new Error("Envoi des photos impossible : vérifiez le réseau.");
    out.push(path);
  }
  return out;
}
const km = (v: FormDataEntryValue | null) => { const n = Math.round(Number(String(v ?? "").replace(/\s/g, ""))); return Number.isFinite(n) && n > 0 ? n : null; };
const txt = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim(); return s ? s.slice(0, 500) : null; };

/** « Je prends le véhicule » */
export async function startTrip(fd: FormData): Promise<R> {
  const s = await requireSession();
  const vehicleId = String(fd.get("vehicle_id") ?? "");
  if (!UUID.test(vehicleId)) return { ok: false, error: "Choisissez le véhicule." };
  const k = km(fd.get("km"));
  if (!k) return { ok: false, error: "Tapez le kilométrage du compteur." };
  const fuel = String(fd.get("fuel") ?? "");
  if (!FUELS.includes(fuel)) return { ok: false, error: "Choisissez le niveau de carburant." };
  const supabase = await createClient();
  const { data: open } = await supabase.from("vehicle_trips").select("id").eq("vehicle_id", vehicleId).is("in_at", null).maybeSingle();
  if (open) return { ok: false, error: "Ce véhicule n'a pas encore été déposé. Demandez à la Direction." };
  try {
    const prefix = `${vehicleId}/trajets/${new Date().toISOString().slice(0, 10)}-${s.employee.id.slice(0, 8)}-${Date.now()}`;
    const photos = [...(await savePhotos(fd, "compteur", prefix)), ...(await savePhotos(fd, "etat", prefix))];
    if (photos.length < 2) return { ok: false, error: "Ajoutez la photo du compteur et au moins une photo du véhicule." };
    const { error } = await supabase.from("vehicle_trips").insert({ vehicle_id: vehicleId, employee_id: s.employee.id, out_km: k, out_fuel: fuel, out_photos: photos, out_note: txt(fd.get("note")), problem: txt(fd.get("problem")) });
    if (error) return { ok: false, error: error.message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Envoi impossible." };
  }
  revalidatePath("/vehicule");
  revalidatePath(`/vehicules/${vehicleId}`);
  return { ok: true };
}

/** « Je dépose le véhicule » */
export async function endTrip(fd: FormData): Promise<R> {
  const s = await requireSession();
  const tripId = String(fd.get("trip_id") ?? "");
  if (!UUID.test(tripId)) return { ok: false, error: "Trajet introuvable." };
  const supabase = await createClient();
  const { data: t } = await supabase.from("vehicle_trips").select("id, vehicle_id, employee_id, out_km, problem").eq("id", tripId).is("in_at", null).maybeSingle();
  if (!t || (t.employee_id !== s.employee.id && !s.can("vehicles.manage"))) return { ok: false, error: "Trajet introuvable." };
  const k = km(fd.get("km"));
  if (!k) return { ok: false, error: "Tapez le kilométrage du compteur." };
  if (t.out_km && k < Number(t.out_km)) return { ok: false, error: `Le kilométrage ne peut pas être plus petit qu'au départ (${t.out_km} km).` };
  const fuel = String(fd.get("fuel") ?? "");
  if (!FUELS.includes(fuel)) return { ok: false, error: "Choisissez le niveau de carburant." };
  const lat = Number(fd.get("lat")), lng = Number(fd.get("lng"));
  try {
    const prefix = `${t.vehicle_id}/trajets/${new Date().toISOString().slice(0, 10)}-${String(t.employee_id).slice(0, 8)}-${Date.now()}-depot`;
    const photos = [...(await savePhotos(fd, "compteur", prefix)), ...(await savePhotos(fd, "parking", prefix)), ...(await savePhotos(fd, "etat", prefix))];
    if (photos.length < 2) return { ok: false, error: "Ajoutez la photo du compteur et la photo de l'endroit où il est garé." };
    const pb = txt(fd.get("problem"));
    const { error } = await supabase.from("vehicle_trips").update({
      in_at: new Date().toISOString(), in_km: k, in_fuel: fuel, in_photos: photos, in_note: txt(fd.get("note")),
      in_lat: Number.isFinite(lat) && lat !== 0 ? lat : null, in_lng: Number.isFinite(lng) && lng !== 0 ? lng : null,
      ...(pb ? { problem: [t.problem, pb].filter(Boolean).join(" / ") } : {}),
    }).eq("id", tripId);
    if (error) return { ok: false, error: error.message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Envoi impossible." };
  }
  revalidatePath("/vehicule");
  revalidatePath(`/vehicules/${t.vehicle_id}`);
  return { ok: true };
}
