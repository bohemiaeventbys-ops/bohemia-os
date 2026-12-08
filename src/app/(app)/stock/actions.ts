"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { fail, str, type ActionResult } from "@/lib/action";
import { uploadStockPhoto } from "@/lib/stock";

function int(fd: FormData, key: string) {
  const v = str(fd, key);
  if (!v) return 0;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}

function themes(fd: FormData) {
  const picked = fd.getAll("themes").map(String);
  const extra = (str(fd, "themes_extra") ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  return Array.from(new Set([...picked, ...extra].map((t) => t.charAt(0).toUpperCase() + t.slice(1))));
}

function itemPayload(fd: FormData) {
  return {
    name: str(fd, "name"),
    category_id: str(fd, "category_id"),
    themes: themes(fd),
    unit: str(fd, "unit") ?? "pièce",
    location: str(fd, "location"),
    code: str(fd, "code")?.toUpperCase() ?? null,
    name_ar: str(fd, "name_ar"),
    dimensions: str(fd, "dimensions"),
    color: str(fd, "color"),
    notes: str(fd, "notes"),
    min_qty: Math.max(0, int(fd, "min_qty") || 0),
    // champs ajoutés par la mise à jour du 28 nov. : envoyés seulement s'ils sont remplis
    ...(str(fd, "material") ? { material: str(fd, "material") } : {}),
    ...(str(fd, "shape") ? { shape: str(fd, "shape") } : {}),
  };
}

function refresh(itemId?: string, eventId?: string) {
  revalidatePath("/stock");
  if (itemId) revalidatePath(`/stock/${itemId}`);
  if (eventId) {
    revalidatePath(`/evenements/${eventId}`);
    revalidatePath(`/evenements/${eventId}/materiel`);
  }
}

export async function createItem(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("stock.manage")) return { error: "Réservé au dépôt et à la direction." };
  const p = itemPayload(fd);
  if (!p.name) return { error: "Donnez un nom à l'article." };
  const qty = int(fd, "qty_good");
  if (Number.isNaN(qty) || qty < 0) return { error: "Quantité invalide." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("stock_items").insert({ ...p, qty_good: 0, created_by: s.employee.id }).select("id").single();
  if (error) return fail(error);
  const up = await uploadStockPhoto(supabase, `items/${data.id}`, fd.get("photo"));
  if (up.error) return { error: `Article créé, mais ${up.error.toLowerCase()}`, redirect: `/stock/${data.id}` };
  if (up.path) await supabase.from("stock_items").update({ photo_path: up.path }).eq("id", data.id);
  // La quantité de départ passe par une entrée en stock : elle apparaît dans l'historique de l'article
  if (qty > 0) {
    const { error: e2 } = await supabase.rpc("stock_adjust", { p_item: data.id, p_delta: qty, p_note: "Inventaire de départ" });
    if (e2) return { error: `Article créé, mais la quantité n'a pas été enregistrée : ${e2.message}`, redirect: `/stock/${data.id}` };
  }
  refresh(data.id);
  return { redirect: `/stock/${data.id}` };
}

export async function updateItem(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("stock.manage")) return { error: "Réservé au dépôt et à la direction." };
  const id = str(fd, "id");
  const p = itemPayload(fd);
  if (!id || !p.name) return { error: "Donnez un nom à l'article." };
  const supabase = await createClient();
  const up = await uploadStockPhoto(supabase, `items/${id}`, fd.get("photo"));
  if (up.error) return { error: up.error };
  const { error } = await supabase.from("stock_items").update({ ...p, ...(up.path ? { photo_path: up.path } : {}) }).eq("id", id);
  if (error) return fail(error);
  refresh(id);
  return { redirect: `/stock/${id}` };
}

export async function archiveItem(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("stock.manage")) return { error: "Réservé au dépôt et à la direction." };
  const id = str(fd, "id");
  const supabase = await createClient();
  const { error } = await supabase.from("stock_items").update({ is_active: fd.get("active") === "1" }).eq("id", id!);
  if (error) return fail(error);
  refresh(id!);
  return { ok: fd.get("active") === "1" ? "Article remis dans l'inventaire." : "Article retiré de l'inventaire (historique conservé)." };
}

/** Entrée en stock (+) ou correction (−) */
export async function adjustStock(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const n = int(fd, "qty");
  const sign = fd.get("sign") === "-" ? -1 : 1;
  if (!id || !n || Number.isNaN(n) || n <= 0) return { error: "Indiquez une quantité." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stock_adjust", { p_item: id, p_delta: sign * n, p_note: str(fd, "note") ?? (sign > 0 ? "Entrée en stock" : "Correction d'inventaire") });
  if (error) return fail(error);
  refresh(id);
  return { ok: sign > 0 ? `${n} ajouté(s) au stock.` : `${n} retiré(s) du stock.` };
}

/** Mettre directement le nombre exact en bon état (ex. 20 chaises) */
export async function setStockCount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const n = int(fd, "qty");
  if (!id || Number.isNaN(n) || n < 0) return { error: "Écrivez un nombre." };
  const supabase = await createClient();
  const { data: item, error: e1 } = await supabase.from("stock_items").select("qty_good").eq("id", id).single();
  if (e1 || !item) return fail(e1 ?? { message: "Article introuvable" });
  const delta = n - Number(item.qty_good);
  if (delta === 0) return { ok: "C'est déjà le bon nombre." };
  const { error } = await supabase.rpc("stock_adjust", { p_item: id, p_delta: delta, p_note: "Nombre corrigé" });
  if (error) return fail(error);
  refresh(id);
  return { ok: `C'est noté : ${n}.` };
}

/** Signaler un article abîmé ou cassé au dépôt (hors événement) */
export async function flagItem(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const n = int(fd, "qty");
  const to = str(fd, "to");
  if (!id || !n || Number.isNaN(n) || n <= 0) return { error: "Indiquez combien." };
  const supabase = await createClient();
  const up = await uploadStockPhoto(supabase, `items/${id}`, fd.get("photo"));
  if (up.error) return { error: up.error };
  const { error } = await supabase.rpc("stock_flag", { p_item: id, p_qty: n, p_to: to, p_note: str(fd, "note"), p_photo: up.path });
  if (error) return fail(error);
  refresh(id);
  return { ok: "C'est noté." };
}

export async function repairedItem(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const n = int(fd, "qty");
  if (!id || !n || Number.isNaN(n) || n <= 0) return { error: "Indiquez combien sont réparés." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stock_repaired", { p_item: id, p_qty: n, p_note: str(fd, "note") });
  if (error) return fail(error);
  refresh(id);
  return { ok: `${n} remis en bon état.` };
}

export async function discardItem(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const n = int(fd, "qty");
  if (!id || !n || Number.isNaN(n) || n <= 0) return { error: "Indiquez combien sont jetés." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stock_discard", { p_item: id, p_qty: n, p_from: str(fd, "from") ?? "broken", p_note: str(fd, "note") });
  if (error) return fail(error);
  refresh(id);
  return { ok: `${n} jeté(s).` };
}

// ---------------------------------------------------------------------
// Matériel d'un événement
// ---------------------------------------------------------------------
export async function reserveItem(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const eventId = str(fd, "event_id");
  const itemId = str(fd, "item_id");
  const n = int(fd, "qty");
  if (!eventId || !itemId) return { error: "Choisissez un article." };
  if (Number.isNaN(n) || n < 0) return { error: "Quantité invalide." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stock_reserve", { p_event: eventId, p_item: itemId, p_qty: n, p_note: str(fd, "note") });
  if (error) return fail(error);
  if (n > 0 && fd.has("finish")) {
    const { data: line } = await supabase.from("event_items").select("id").eq("event_id", eventId).eq("item_id", itemId).maybeSingle();
    if (line) await supabase.rpc("stock_set_finish", { p_line: line.id, p_finish: str(fd, "finish") ?? "" });
  }
  refresh(itemId, eventId);
  return { ok: n === 0 ? "Retiré de la liste." : "Réservé pour l'événement." };
}

export async function setLineStep(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const line = str(fd, "line_id");
  const eventId = str(fd, "event_id");
  const step = str(fd, "step");
  if (!line || !step) return { error: "Action invalide." };
  const supabase = await createClient();
  let photo: string | null = null;
  if (step === "charge") {
    const up = await uploadStockPhoto(supabase, `events/${eventId}`, fd.get("photo"));
    if (up.error) return { error: up.error };
    photo = up.path;
  }
  const { error } = await supabase.rpc("stock_set_step", { p_line: line, p_step: step, p_photo: photo });
  if (error) return fail(error);
  refresh(undefined, eventId ?? undefined);
  return { ok: step === "prepare" ? "Préparé." : step === "charge" ? "Chargé dans la voiture." : "Remis en réservé." };
}

export async function returnLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const line = str(fd, "line_id");
  const eventId = str(fd, "event_id");
  const vals = ["good", "repair", "broken", "missing"].map((k) => int(fd, k));
  if (!line || vals.some((v) => Number.isNaN(v) || v < 0)) return { error: "Quantités invalides." };
  const supabase = await createClient();
  const up = await uploadStockPhoto(supabase, `events/${eventId}`, fd.get("photo"));
  if (up.error) return { error: up.error };
  const { error } = await supabase.rpc("stock_return", {
    p_line: line, p_good: vals[0], p_repair: vals[1], p_broken: vals[2], p_missing: vals[3], p_note: str(fd, "note"), p_photo: up.path,
  });
  if (error) return fail(error);
  refresh(undefined, eventId ?? undefined);
  return { ok: vals[1] + vals[2] + vals[3] > 0 ? "Retour enregistré. Une tâche a été créée pour le dépôt." : "Retour enregistré : tout est en bon état." };
}

/** Prêt d'outillage (visseuse, perceuse…) à un employé */
export async function lendTool(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const employee = str(fd, "employee_id");
  const qty = int(fd, "qty") || 1;
  if (!id || !employee) return { error: "Choisissez la personne." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("tool_lend", { p_item: id, p_employee: employee, p_qty: qty, p_due: str(fd, "due_back"), p_event: str(fd, "event_id"), p_note: str(fd, "note") });
  if (error) return fail(error);
  refresh(id);
  return { ok: "C'est noté : on sait qui l'a." };
}

export async function returnTool(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const loan = str(fd, "loan_id");
  const id = str(fd, "id");
  if (!loan) return { error: "Prêt introuvable." };
  const ok = str(fd, "state") !== "abime";
  const supabase = await createClient();
  const { error } = await supabase.rpc("tool_return", { p_loan: loan, p_ok: ok, p_note: str(fd, "note") });
  if (error) return fail(error);
  refresh(id ?? undefined);
  return { ok: ok ? "Rendu, merci !" : "Rendu : mis de côté pour réparation." };
}

/** Réserve plusieurs articles d'un coup (tout ou rien, disponibilité vérifiée au moment de confirmer). */
export async function reserveMany(eventId: string, lines: { item_id: string; qty: number; finish?: string; color?: string; vinyl?: string; zone?: string; short?: boolean; note?: string; ref_photo_path?: string | null }[]): Promise<{ ok: true; n: number } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !Array.isArray(lines) || !lines.length || lines.length > 200) return { ok: false, error: "Liste vide." };
  const clean = lines.map((l) => ({
    item_id: String(l.item_id), qty: Math.max(1, Math.floor(Number(l.qty) || 0)),
    finish: (l.finish ?? "").slice(0, 200), color: (l.color ?? "").slice(0, 120), vinyl: (l.vinyl ?? "").slice(0, 300), zone: (l.zone ?? "").slice(0, 200), short: !!l.short, note: (l.note ?? "").slice(0, 500),
    ref_photo_path: l.ref_photo_path && l.ref_photo_path.startsWith(`events/${eventId}/`) ? l.ref_photo_path : null,
  }));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stock_reserve_many", { p_event: eventId, p_lines: clean });
  if (error) return { ok: false, error: error.message.includes("Permission") ? "Action non autorisée pour votre profil." : error.message };
  refresh(undefined, eventId);
  revalidatePath(`/evenements/${eventId}/fiche`);
  revalidatePath("/terrain");
  return { ok: true, n: Number(data ?? clean.length) };
}

/** Modifie la finition, la zone de pose ou la photo de référence d'une ligne */
export async function saveLineDetails(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const line = str(fd, "line_id");
  const eventId = str(fd, "event_id");
  if (!line) return { error: "Action invalide." };
  const supabase = await createClient();
  let photo: string | null = null;
  const f = fd.get("ref_photo");
  if (f instanceof File && f.size > 0) {
    const up = await uploadStockPhoto(supabase, `events/${eventId}`, f);
    if (up.error) return { error: up.error };
    photo = up.path;
  }
  const { error } = await supabase.rpc("stock_line_details", { p_line: line, p_finish: str(fd, "finish") ?? "", p_zone: str(fd, "zone") ?? "", p_ref_photo: photo, p_color: str(fd, "color") ?? "", p_vinyl: str(fd, "vinyl") ?? "" });
  if (error) return fail(error);
  refresh(undefined, eventId ?? undefined);
  return { ok: "Consignes enregistrées." };
}

export async function createCategory(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const name = str(fd, "name");
  if (!name) return { error: "Donnez un nom." };
  const supabase = await createClient();
  const { error } = await supabase.from("stock_categories").insert({ name, parent_id: str(fd, "parent_id") });
  if (error) return fail(error);
  revalidatePath("/stock");
  return { ok: "Catégorie créée." };
}

/** Supprimer un article (propriétaire seule). S'il a déjà servi à un événement, il est retiré de l'inventaire (historique gardé). */
export async function deleteItem(id: string): Promise<{ ok: true; archived: boolean } | { ok: false; error: string }> {
  const s = await requireSession();
  if (!s.can("finance.view")) return { ok: false, error: "Réservé à la Direction." };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Article invalide." };
  const supabase = await createClient();
  const { data: gone, error } = await supabase.from("stock_items").delete().eq("id", id).select("id");
  if (error || !gone?.length) {
    // Déjà utilisé sur des fiches d'événements : on le retire seulement de l'inventaire
    const { error: e2 } = await supabase.from("stock_items").update({ is_active: false }).eq("id", id);
    if (e2) return { ok: false, error: e2.message };
    refresh(id);
    return { ok: true, archived: true };
  }
  refresh(id);
  return { ok: true, archived: false };
}

/** Retirer un article de la liste « Mobilier et matériel à prendre » d'un événement (seulement s'il est encore « Réservé »). */
export async function removeEventLine(eventId: string, itemId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await requireSession();
  if (!(s.can("stock.manage") || s.can("stock.move") || s.can("events.manage"))) return { ok: false, error: "Vous n'avez pas le droit de modifier le matériel." };
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(eventId) || !uuid.test(itemId)) return { ok: false, error: "Article introuvable." };
  const supabase = await createClient();
  const { data: line } = await supabase.from("event_items").select("status").eq("event_id", eventId).eq("item_id", itemId).maybeSingle();
  if (!line) { refresh(itemId, eventId); return { ok: true }; }
  if (line.status !== "reserve") return { ok: false, error: "Déjà préparé ou chargé : faites-le revenir au dépôt d'abord." };
  const { error } = await supabase.rpc("stock_reserve", { p_event: eventId, p_item: itemId, p_qty: 0, p_note: null });
  if (error) return { ok: false, error: error.message };
  refresh(itemId, eventId);
  return { ok: true };
}
