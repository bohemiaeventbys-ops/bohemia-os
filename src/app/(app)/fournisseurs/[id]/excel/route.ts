import ExcelJS from "exceljs";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Activity } from "@/lib/activities";

export const runtime = "nodejs";

const CAT: Record<string, string> = { stand: "Stand", gonflable: "Gonflable / jeu", animation: "Animation", atelier: "Atelier" };

/** Excel des prestations d'un prestataire sur tous les événements saisis (propriétaire seule).
 *  Colonne « Prix » à remplir (sauf articles déjà chiffrés) ; le total se calcule tout seul. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await getSession();
  if (!s || !s.can("finance.view")) return new NextResponse("Accès refusé", { status: 403 });
  const supabase = await createClient();
  const { data: x } = await supabase.from("suppliers").select("id, name").eq("id", id).maybeSingle<{ id: string; name: string }>();
  if (!x) return new NextResponse("Introuvable", { status: 404 });

  const first = x.name.trim().toLowerCase();
  const { data: catData } = await supabase.from("activity_catalog").select("*");
  const acts = ((catData ?? []) as (Activity & { made_by?: string | null })[])
    .filter((a) => a.made_by && a.made_by.toLowerCase() !== "bohemia" && first.startsWith(a.made_by.trim().toLowerCase()));
  const byCode = new Map(acts.map((a) => [a.code, a]));

  const [{ data: eaData }, { data: svcData }] = await Promise.all([
    acts.length ? supabase.from("event_activities").select("event_id, code, qty, note").in("code", acts.map((a) => a.code)) : Promise.resolve({ data: [] }),
    supabase.from("event_services").select("id, event_id, status, description").eq("supplier_id", id),
  ]);
  const svcs = ((svcData ?? []) as { id: string; event_id: string; status: string; description: string }[]).filter((v) => v.status !== "annule");
  const { data: slData } = svcs.length ? await supabase.from("event_service_lines").select("id, service_id, label, qty").in("service_id", svcs.map((v) => v.id)) : { data: [] };
  const sl = (slData ?? []) as { id: string; service_id: string; label: string; qty: number }[];
  const { data: spData } = sl.length ? await supabase.from("event_service_line_prices").select("line_id, unit_cost").in("line_id", sl.map((l) => l.id)) : { data: [] };
  const unitCost = new Map(((spData ?? []) as { line_id: string; unit_cost: number | null }[]).map((p) => [p.line_id, p.unit_cost]));
  const svcEvent = new Map(svcs.map((v) => [v.id, v.event_id]));

  type Row = { event: string; what: string; cat: string; qty: number | null; price: number | null };
  const rows: Row[] = [];
  for (const ea of (eaData ?? []) as { event_id: string; code: string; qty: number }[]) {
    const a = byCode.get(ea.code); if (!a) continue;
    const counted = a.category === "stand" || (a.category === "atelier" && !a.flat);
    rows.push({ event: ea.event_id, what: a.name, cat: CAT[a.category] ?? a.category, qty: counted ? ea.qty : null, price: null });
  }
  for (const l of sl) {
    const ev = svcEvent.get(l.service_id); if (!ev) continue;
    const u = unitCost.get(l.id);
    rows.push({ event: ev, what: l.label, cat: "Article", qty: Number(l.qty), price: u == null ? null : Number(u) * Number(l.qty) });
  }

  const evIds = Array.from(new Set(rows.map((r) => r.event)));
  const { data: evData } = evIds.length ? await supabase.from("events").select("id, name, event_date, status").in("id", evIds) : { data: [] };
  const evs = new Map(((evData ?? []) as { id: string; name: string; event_date: string; status: string }[]).filter((e) => e.status !== "annule").map((e) => [e.id, e]));
  const list = rows.filter((r) => evs.has(r.event))
    .sort((a, b) => evs.get(a.event)!.event_date.localeCompare(evs.get(b.event)!.event_date) || a.what.localeCompare(b.what));

  const who = x.name.split(/\s+/)[0];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Prestations ${who}`.slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Date", key: "date", width: 12 },
    { header: "Événement", key: "event", width: 38 },
    { header: "Prestation", key: "what", width: 28 },
    { header: "Type", key: "cat", width: 16 },
    { header: "Nb personnes", key: "qty", width: 14 },
    { header: `Prix ${who} (DH)`, key: "price", width: 16 },
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC94C75" } };
  head.height = 22;
  for (const r of list) {
    const e = evs.get(r.event)!;
    const [y, m, d] = e.event_date.split("-").map(Number);
    const row = ws.addRow({ date: new Date(Date.UTC(y, m - 1, d)), event: e.name, what: r.what, cat: r.cat, qty: r.qty, price: r.price });
    row.getCell("date").numFmt = "dd/mm/yyyy";
    const p = row.getCell("price");
    p.numFmt = "#,##0.00";
    if (r.price == null) p.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFBE0E9" } };
  }
  const last = ws.rowCount;
  const tot = ws.addRow({ event: "TOTAL", price: list.length ? { formula: `SUM(F2:F${last})` } : 0 });
  tot.font = { bold: true, size: 12 };
  tot.getCell("price").numFmt = "#,##0.00";
  tot.getCell("price").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDF0DA" } };
  ws.addRow({});
  ws.addRow({ event: "Cases roses : tapez le prix payé. Le total se calcule tout seul." }).font = { italic: true, color: { argb: "FF666666" } };

  const buf = await wb.xlsx.writeBuffer();
  const name = `prestations-${who.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "")}.xlsx`;
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
