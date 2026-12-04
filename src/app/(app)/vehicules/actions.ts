"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";
import { LOG_KINDS, VDOC_KINDS, VEHICLE_BUCKET } from "@/lib/vehicles";

async function guard() {
  const s = await requireSession();
  if (!(s.can("vehicles.manage") || s.can("finance.view"))) return null;
  return s;
}
const intOrNull = (v: string | null) => { if (!v) return null; const n = Math.round(Number(v.replace(/\s/g, ""))); return Number.isFinite(n) && n >= 0 ? n : null; };
const numOrNull = (v: string | null) => { if (!v) return null; const n = Number(v.replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : null; };
const dateOrNull = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

async function bucket() {
  const admin = createAdminClient();
  const { data: b } = await admin.storage.getBucket(VEHICLE_BUCKET);
  if (!b) await admin.storage.createBucket(VEHICLE_BUCKET, { public: false, fileSizeLimit: 15 * 1024 * 1024 });
  return admin;
}
function checkFile(file: FormDataEntryValue | null): File | string | null {
  if (!(file instanceof File) || file.size === 0) return null;
  if (!(file.type.startsWith("image/") || file.type === "application/pdf")) return "Photo ou PDF seulement.";
  if (file.size > 15 * 1024 * 1024) return "Fichier trop lourd (15 Mo maximum).";
  return file;
}
const extOf = (f: File) => (f.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";

export async function saveVehicle(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await guard())) return { error: "Permission refusée." };
  const id = str(fd, "id");
  const name = str(fd, "name");
  if (!name) return { error: "Donnez un nom au véhicule (ex. Renault Master)." };
  const row = {
    name, plate: str(fd, "plate")?.toUpperCase() ?? null, year: intOrNull(str(fd, "year")), km: intOrNull(str(fd, "km")),
    driver_id: str(fd, "driver_id"), insurance_until: dateOrNull(str(fd, "insurance_until")),
    tech_visit_last: dateOrNull(str(fd, "tech_visit_last")), tech_visit_next: dateOrNull(str(fd, "tech_visit_next")),
    oil_last: dateOrNull(str(fd, "oil_last")), oil_last_km: intOrNull(str(fd, "oil_last_km")),
    oil_next: dateOrNull(str(fd, "oil_next")), oil_next_km: intOrNull(str(fd, "oil_next_km")), notes: str(fd, "notes"),
  };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("vehicles").update(row).eq("id", id);
    if (error) return fail(error);
    revalidatePath(`/vehicules/${id}`);
    revalidatePath("/vehicules");
    return { ok: "Enregistré." };
  }
  const { data, error } = await supabase.from("vehicles").insert(row).select("id").single();
  if (error) return fail(error);
  revalidatePath("/vehicules");
  return { redirect: `/vehicules/${data.id}` };
}

export async function uploadVehicleDocs(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await guard())) return { error: "Permission refusée." };
  const id = str(fd, "id");
  const kind = str(fd, "kind") ?? "autre";
  if (!id || !(kind in VDOC_KINDS)) return { error: "Invalide." };
  const files = fd.getAll("file").map(checkFile).filter((f) => f !== null);
  if (!files.length) return { error: "Choisissez une photo ou un PDF." };
  const bad = files.find((f) => typeof f === "string");
  if (bad) return { error: bad as string };
  const admin = await bucket();
  for (const [i, f] of (files as File[]).entries()) {
    const { error } = await admin.storage.from(VEHICLE_BUCKET).upload(`${id}/docs/${kind}-${Date.now()}${i ? `-${i}` : ""}.${extOf(f)}`, f, { contentType: f.type });
    if (error) return fail(error);
  }
  revalidatePath(`/vehicules/${id}`);
  return { ok: files.length > 1 ? `${files.length} documents ajoutés.` : "Document ajouté." };
}

export async function removeVehicleDoc(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await guard())) return { error: "Permission refusée." };
  const id = str(fd, "id");
  const path = str(fd, "path");
  if (!id || !path || !path.startsWith(`${id}/docs/`) || path.includes("..")) return { error: "Invalide." };
  const admin = createAdminClient();
  const { error } = await admin.storage.from(VEHICLE_BUCKET).remove([path]);
  if (error) return fail(error);
  revalidatePath(`/vehicules/${id}`);
  return { ok: "Document supprimé." };
}

export async function addVehicleLog(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await guard();
  if (!s) return { error: "Permission refusée." };
  const id = str(fd, "id");
  const kind = str(fd, "kind") ?? "autre";
  if (!id || !(kind in LOG_KINDS)) return { error: "Invalide." };
  const f = checkFile(fd.get("file"));
  if (typeof f === "string") return { error: f };
  let file_path: string | null = null;
  if (f) {
    const admin = await bucket();
    file_path = `${id}/factures/${kind}-${Date.now()}.${extOf(f)}`;
    const { error } = await admin.storage.from(VEHICLE_BUCKET).upload(file_path, f, { contentType: f.type });
    if (error) return fail(error);
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("vehicle_logs").insert({
    vehicle_id: id, kind, log_date: dateOrNull(str(fd, "log_date")) ?? undefined, km: intOrNull(str(fd, "km")),
    liters: numOrNull(str(fd, "liters")), description: str(fd, "description"), file_path,
  }).select("id").single();
  if (error) return fail(error);
  const amount = numOrNull(str(fd, "amount"));
  if (amount !== null && s.can("finance.view")) {
    const { error: e2 } = await supabase.from("vehicle_log_amounts").upsert({ log_id: data.id, amount_mad: amount });
    if (e2) return fail(e2);
  }
  revalidatePath(`/vehicules/${id}`);
  revalidatePath("/vehicules");
  return { ok: "Ajouté à l'historique." };
}

export async function deleteVehicleLog(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await guard())) return { error: "Permission refusée." };
  const id = str(fd, "log_id");
  const supabase = await createClient();
  const { data, error } = await supabase.from("vehicle_logs").delete().eq("id", id!).select("vehicle_id, file_path");
  if (error) return fail(error);
  const row = data?.[0];
  if (row?.file_path) await createAdminClient().storage.from(VEHICLE_BUCKET).remove([row.file_path as string]);
  if (row) revalidatePath(`/vehicules/${row.vehicle_id}`);
  return { ok: "Supprimé." };
}
