import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { PROOF_BUCKET } from "@/lib/clients";
import { STOCK_BUCKET } from "@/lib/stock";
import { logSensitive } from "@/lib/audit";
import { canFieldDocs, fieldEventIds } from "@/lib/server/field-scope";

export const dynamic = "force-dynamic";
const HOURS = 72; // la copie sur le téléphone s'efface toute seule après 3 jours

/** « Télécharger pour le terrain » : les dossiers où la personne est affectée, avec ce que son rôle a le droit de voir. */
export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Connexion requise" }, { status: 401 });
  const supabase = await createClient();
  const ids = await fieldEventIds(supabase, s);
  const canDocs = canFieldDocs(s);
  const canScan = s.can("stock.move") || s.can("stock.manage") || s.can("events.manage") || ids.length > 0;

  await Promise.all(ids.map((id) => supabase.rpc("checklist_ensure", { p_event: id })));
  const none = ["00000000-0000-0000-0000-000000000000"];
  const inIds = ids.length ? ids : none;
  const [{ data: evs }, { data: team }, { data: assign }, { data: checks }, { data: proofs }, { data: dphotos }, { data: fdocs }, { data: punches }, quotes] = await Promise.all([
    supabase.from("events").select("id, name, event_type, event_date, address, load_at, delivery_at, setup_at, start_at, teardown_at, access_notes, site_contact_name, site_contact_phone, client_phone").in("id", inIds).order("event_date"),
    supabase.from("event_team").select("event_id, role_label, employees(first_name)").in("event_id", inIds),
    supabase.from("event_assignments").select("event_id, role, external_name, employees!event_assignments_employee_id_fkey(first_name)").in("event_id", inIds),
    supabase.from("event_checklist").select("id, event_id, label, done, updated_at, sort_order").in("event_id", inIds).order("sort_order"),
    supabase.from("design_proofs").select("id, event_id, title, version, file_path").in("event_id", inIds).eq("status", "valide").order("version", { ascending: false }),
    supabase.from("event_design_photos").select("id, event_id, section, file_path").in("event_id", inIds).order("created_at"),
    supabase.from("field_docs").select("id, event_id, kind, file_path").in("event_id", inIds).in("kind", ["photo_installation", "preuve_livraison"]).not("file_path", "is", null).order("created_at"),
    supabase.from("field_punches").select("event_id, kind, punched_at").in("event_id", inIds).eq("employee_id", s.employee.id).order("punched_at"),
    canDocs ? supabase.from("quotes").select("id, event_id, number, status").in("event_id", inIds).neq("status", "brouillon") : Promise.resolve({ data: [] as { id: string; event_id: string; number: string; status: string }[] }),
  ]);
  const materials = await Promise.all(ids.map(async (id) => ({ id, rows: ((await supabase.rpc("event_scan_summary", { p_event: id })).data ?? []) as Record<string, unknown>[] })));

  // Une seule version validée par titre de design (la plus récente)
  const seen = new Set<string>();
  const proofList = (proofs ?? []).filter((p) => { const k = `${p.event_id}|${p.title}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const [proofUrls, designUrls, fieldUrls, stockUrls] = await Promise.all([
    signedUrls(supabase, PROOF_BUCKET, proofList.map((p) => p.file_path as string), 3600),
    signedUrls(supabase, PROOF_BUCKET, (dphotos ?? []).map((p) => p.file_path as string), 3600),
    signedUrls(supabase, "field-docs", (fdocs ?? []).map((p) => p.file_path as string), 3600),
    signedUrls(supabase, STOCK_BUCKET, materials.flatMap((m) => m.rows.map((r) => r.photo_path as string | null)), 3600),
  ]);
  const assets: { key: string; url: string }[] = [];
  const add = (key: string, url: string | undefined) => { if (url && !assets.some((a) => a.key === key)) assets.push({ key, url }); return url ? key : null; };
  const name = (x: unknown) => ((Array.isArray(x) ? x[0] : x) as { first_name?: string } | null)?.first_name ?? "";
  const SECTION: Record<string, string> = { setup: "Set up", welcome: "Welcome board", autres: "Design" };

  const events = (evs ?? []).map((e) => ({
    id: e.id, name: e.name, event_type: e.event_type, event_date: e.event_date, address: e.address,
    times: [["Chargement", e.load_at], ["Livraison", e.delivery_at], ["Installation", e.setup_at], ["Début", e.start_at], ["Démontage", e.teardown_at]].filter(([, at]) => at).map(([label, at]) => ({ label, at })),
    access_notes: e.access_notes, site_contact_name: e.site_contact_name, site_contact_phone: e.site_contact_phone, client_phone: e.client_phone,
    team: [
      ...(team ?? []).filter((t) => t.event_id === e.id).map((t) => ({ name: name(t.employees), role: (t.role_label as string) ?? "" })),
      ...(assign ?? []).filter((t) => t.event_id === e.id).map((t) => ({ name: name(t.employees) || (t.external_name as string) || "", role: t.role as string })),
    ],
    materials: (materials.find((m) => m.id === e.id)?.rows ?? []).map((r) => ({
      line_id: r.line_id, item_id: r.item_id, name: r.name, ref_code: r.ref_code, track_units: r.track_units, status: r.status,
      reserved: r.reserved, loaded: r.loaded, back_ok: r.back_ok, back_damaged: r.back_damaged, missing: r.missing, available: r.available,
      photo: r.photo_path ? add(`stock:${r.photo_path}`, stockUrls.get(r.photo_path as string)) : null,
    })),
    checklist: (checks ?? []).filter((c) => c.event_id === e.id).map((c) => ({ id: c.id, label: c.label, done: c.done, updated_at: c.updated_at })),
    design: [
      ...proofList.filter((p) => p.event_id === e.id).map((p) => ({ key: add(`proof:${p.id}`, proofUrls.get(p.file_path as string)), title: `${p.title} (v${p.version}, validé)`, pdf: /\.pdf$/i.test(p.file_path as string) })),
      ...(dphotos ?? []).filter((p) => p.event_id === e.id).map((p) => ({ key: add(`dphoto:${p.id}`, designUrls.get(p.file_path as string)), title: SECTION[p.section as string] ?? "Design", pdf: /\.pdf$/i.test(p.file_path as string) })),
    ].filter((d): d is { key: string; title: string; pdf: boolean } => !!d.key),
    photos: (fdocs ?? []).filter((f) => f.event_id === e.id).map((f) => ({ key: add(`field:${f.id}`, fieldUrls.get(f.file_path as string)) })).filter((p): p is { key: string } => !!p.key),
    docs: [
      { key: add(`fiche:${e.id}`, `/api/pdf/fiche/${e.id}`)!, label: "Fiche technique" },
      ...(canDocs ? (quotes.data ?? []).filter((q) => q.event_id === e.id).map((q) => ({ key: add(`devis:${q.id}`, `/api/pdf/devis/${q.id}`)!, label: `Devis ${q.number}` })) : []),
    ],
    punches: (punches ?? []).filter((p) => p.event_id === e.id).map((p) => ({ kind: p.kind, at: p.punched_at })),
  }));

  await logSensitive("terrain_telechargement", null, `${events.length} dossier(s)${canDocs ? " avec devis" : ""}`);
  const now = new Date();
  return NextResponse.json({
    employee_id: s.employee.id, employee_name: s.employee.first_name, generated_at: now.toISOString(),
    expires_at: new Date(now.getTime() + HOURS * 3600000).toISOString(), can_scan: canScan, events, assets,
  }, { headers: { "Cache-Control": "no-store" } });
}
