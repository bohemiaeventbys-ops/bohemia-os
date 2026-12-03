"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, type ActionResult } from "@/lib/action";

async function replaceActivities(eventId: string, rows: { code: string; qty: number }[]): Promise<string | null> {
  await requirePerm(["events.manage", "quotes.make", "finance.view"]);
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return "Événement introuvable.";
  const clean = rows.filter((r) => /^[a-z0-9_]{1,30}$/i.test(r.code)).map((r) => ({ event_id: eventId, code: r.code, qty: Number.isFinite(r.qty) && r.qty > 0 ? Math.round(r.qty) : 1 }));
  const supabase = await createClient();
  const del = supabase.from("event_activities").delete().eq("event_id", eventId);
  const { error: e1 } = clean.length ? await del.not("code", "in", `(${clean.map((c) => `"${c.code}"`).join(",")})`) : await del;
  if (e1) return e1.message;
  if (clean.length) {
    const { error } = await supabase.from("event_activities").upsert(clean, { onConflict: "event_id,code" });
    if (error) return error.message;
  }
  revalidatePath(`/evenements/${eventId}`);
  revalidatePath(`/evenements/${eventId}/recap`);
  revalidatePath(`/evenements/${eventId}/fiche`);
  return null;
}

/** Enregistrement automatique à chaque toucher */
export async function autoSaveActivities(eventId: string, rows: { code: string; qty: number }[]): Promise<{ ok: boolean }> {
  return { ok: (await replaceActivities(eventId, rows)) === null };
}

/** Bouton « Enregistrer » : enregistre et revient à l'événement */
export async function saveActivities(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const eventId = String(fd.get("event_id") ?? "");
  const rows = fd.getAll("code").map(String).map((code) => ({ code, qty: Number(fd.get(`qty_${code}`) ?? 1) }));
  const err = await replaceActivities(eventId, rows);
  if (err) return fail(err);
  return { redirect: `/evenements/${eventId}#activites` };
}
