"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, type ActionResult } from "@/lib/action";

/** Enregistre en une fois les activités cochées d'un événement */
export async function saveActivities(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm(["events.manage", "quotes.make", "finance.view"]);
  const eventId = String(fd.get("event_id") ?? "");
  if (!eventId) return { error: "Événement introuvable." };
  const codes = fd.getAll("code").map(String);
  const rows = codes.map((code) => {
    const n = Math.round(Number(fd.get(`qty_${code}`) ?? 1));
    return { event_id: eventId, code, qty: Number.isFinite(n) && n > 0 ? n : 1 };
  });
  const supabase = await createClient();
  const del = supabase.from("event_activities").delete().eq("event_id", eventId);
  const { error: e1 } = codes.length ? await del.not("code", "in", `(${codes.map((c) => `"${c}"`).join(",")})`) : await del;
  if (e1) return fail(e1);
  if (rows.length) {
    const { error } = await supabase.from("event_activities").upsert(rows, { onConflict: "event_id,code" });
    if (error) return fail(error);
  }
  revalidatePath(`/evenements/${eventId}`);
  return { redirect: `/evenements/${eventId}#activites` };
}
