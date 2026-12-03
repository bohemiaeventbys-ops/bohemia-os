import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Le site Bohemia Birthdays envoie ici chaque demande (en plus du WhatsApp). Public, sans compte. */
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
const txt = (v: unknown, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 30000) return NextResponse.json({ ok: false }, { status: 413, headers: CORS });
  let d: Record<string, unknown>;
  try { d = JSON.parse(raw); } catch { return NextResponse.json({ ok: false }, { status: 400, headers: CORS }); }
  if (d.website) return NextResponse.json({ ok: true }, { headers: CORS }); // robot
  const ref = txt(d.ref, 40);
  const phone = txt(d.phone, 40);
  if (!ref || !/^BB-[\w-]+$/.test(ref) || !phone) return NextResponse.json({ ok: false }, { status: 400, headers: CORS });
  const date = typeof d.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null;
  const acts = Array.isArray(d.acts)
    ? d.acts.slice(0, 60).flatMap((a) => (a && typeof a === "object" && typeof (a as { code?: unknown }).code === "string"
        ? [{ code: String((a as { code: string }).code).slice(0, 30), qty: Math.max(1, Math.min(1000, Math.round(Number((a as { qty?: unknown }).qty) || 1))) }] : []))
    : [];
  const kids = Math.round(Number(d.kids));
  const total = Number(d.total);
  const admin = createAdminClient();
  const { error } = await admin.from("web_orders").upsert({
    ref, phone, parent_name: txt(d.parent), event_date: date, time_start: txt(d.tStart, 10), time_end: txt(d.tEnd, 10),
    place: txt(d.place), outside_casa: !!d.outside, pack: txt(d.pack, 60), kids: Number.isFinite(kids) && kids > 0 ? kids : null,
    child_name: txt(d.child, 80), child_age: txt(d.age, 20), theme: txt(d.theme, 120), acts,
    total_mad: Number.isFinite(total) && total >= 0 ? total : null, message: txt(d.message, 8000),
  }, { onConflict: "ref", ignoreDuplicates: true });
  if (error) return NextResponse.json({ ok: false }, { status: 500, headers: CORS });

  // Prévenir la propriétaire et celles qui font les devis
  const [{ data: owners }, { data: makers }] = await Promise.all([
    admin.from("finance_owner").select("employee_id"),
    admin.from("employee_permissions").select("employee_id").eq("permission", "quotes.make").eq("granted", true),
  ]);
  const ids = Array.from(new Set([...(owners ?? []), ...(makers ?? [])].map((r) => r.employee_id as string)));
  if (ids.length) {
    await admin.from("notifications").insert(ids.map((id) => ({
      recipient_id: id, kind: "commande_site", title: `Nouvelle demande du site : ${txt(d.parent, 60) ?? phone}`,
      body: date ? `Anniversaire le ${date.split("-").reverse().join("/")}` : null, link: "/commandes-site", dedupe_key: `site-${ref}`,
    })));
  }
  return NextResponse.json({ ok: true }, { headers: CORS });
}
