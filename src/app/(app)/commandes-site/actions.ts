"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";

const PERMS = ["finance.view", "quotes.make", "events.manage"];

/** Valider une demande du site : crée l'événement avec ses activités et stands */
export async function validateWebOrder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requirePerm(PERMS);
  const id = str(fd, "id");
  if (!id) return { error: "Demande introuvable." };
  const admin = createAdminClient();
  const { data: o } = await admin.from("web_orders").select("*").eq("id", id).maybeSingle();
  if (!o) return { error: "Demande introuvable." };
  if (o.event_id) return { redirect: `/evenements/${o.event_id}` };
  if (!o.event_date) return { error: "Il manque la date de la fête." };
  const at = (t: string | null) => (t && /^\d{1,2}:\d{2}$/.test(t) ? `${o.event_date}T${t.padStart(5, "0")}:00+01:00` : null);
  const who = o.child_name ? `Anniversaire ${o.child_name}${o.child_age ? ` (${o.child_age} ans)` : ""}` : "Anniversaire";
  const { data: ev, error } = await admin.from("events").insert({
    name: `${who}${o.pack ? ` · ${o.pack}` : ""}`,
    event_type: "anniversaire", status: "confirme",
    client_name: o.parent_name, client_phone: o.phone, event_date: o.event_date,
    address: o.place, start_at: at(o.time_start), end_at: at(o.time_end),
    guests: o.kids, child_name: o.child_name, child_age: o.child_age, theme: o.theme, notes: [o.theme ? `Thème : ${o.theme}` : null, `Demande du site ${o.ref}`, o.message].filter(Boolean).join("\n\n"),
    created_by: s.employee.id,
  }).select("id").single();
  if (error) return fail(error);
  const acts = (Array.isArray(o.acts) ? o.acts : []) as { code: string; qty: number }[];
  if (acts.length) {
    const { data: cat } = await admin.from("activity_catalog").select("code");
    const known = new Set((cat ?? []).map((c) => c.code as string));
    const rows = acts.filter((a) => known.has(a.code)).map((a) => ({ event_id: ev.id, code: a.code, qty: Math.max(1, a.qty || 1) }));
    if (rows.length) await admin.from("event_activities").upsert(rows, { onConflict: "event_id,code" });
  }
  await admin.from("web_orders").update({ status: "validee", event_id: ev.id, handled_by: s.employee.id, handled_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/commandes-site");
  revalidatePath("/semaine");
  return { redirect: `/evenements/${ev.id}` };
}

export async function refuseWebOrder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requirePerm(PERMS);
  const id = str(fd, "id");
  if (!id) return { error: "Demande introuvable." };
  const { error } = await createAdminClient().from("web_orders").update({ status: "refusee", handled_by: s.employee.id, handled_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail(error);
  revalidatePath("/commandes-site");
  return { ok: "Demande retirée." };
}
