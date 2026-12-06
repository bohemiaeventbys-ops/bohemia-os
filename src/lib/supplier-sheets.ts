import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatDate, hhmm, toLocalTime } from "./dates";
import { loadFormulaPacks } from "./formulas";
import { waLink, type EventService, type ServiceLine, type Supplier } from "./suppliers";
import { PROOF_BUCKET } from "./clients";
import type { EventRow } from "./types";

export interface SupplierSheet {
  key: string;
  supplier: string;
  contact: string | null;
  wa: string | null;
  items: { label: string; note?: string | null }[];
  delivery: string;
  notes: string[];
  responsable: string;
  text: string;
}

const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Une fiche par prestataire de l'événement (formule + prestations ajoutées). Jamais de prix. */
export async function buildSupplierSheets(supabase: SupabaseClient, e: EventRow) {
  const [{ data: svc }, { data: ln }, { data: sup }, { data: insp }, packs] = await Promise.all([
    supabase.from("event_services").select("*").eq("event_id", e.id).neq("status", "annule").order("service_date"),
    supabase.from("event_service_lines").select("*").eq("event_id", e.id).order("created_at"),
    supabase.from("suppliers").select("*").eq("is_active", true),
    supabase.from("event_inspirations").select("file_path, is_cover").eq("event_id", e.id).order("is_cover", { ascending: false }).limit(8),
    e.formula_id ? loadFormulaPacks(supabase) : Promise.resolve([]),
  ]);
  const suppliers = (sup ?? []) as Supplier[];
  // Contact chez Bohemia (jamais celui de la cliente) : responsable de l'événement, sinon l'infographiste
  const { data: asg } = await supabase.from("event_assignments").select("employee_id, role, is_lead").eq("event_id", e.id).not("employee_id", "is", null);
  const pick = e.manager_id ?? (asg ?? []).find((a) => a.is_lead)?.employee_id ?? (asg ?? []).find((a) => a.role === "infographiste")?.employee_id ?? (asg ?? []).find((a) => a.role === "commercial")?.employee_id ?? null;
  const { data: resp } = pick ? await supabase.from("employees").select("first_name, phone").eq("id", pick).maybeSingle() : { data: null };
  const responsable = resp ? [resp.first_name, resp.phone].filter(Boolean).join(" · ") : "Bohemia Events";
  const n = e.kids ?? e.guests ?? null;
  const withQty = (item: string) => {
    if (!n) return item;
    if (/cake design|g[aâ]teau/i.test(item)) return `${item} — pour ${n} personnes, ${n >= 20 ? 2 : 1} niveau${n >= 20 ? "x" : ""}`;
    if (/pop.?cake|sabl|cupcake|cookie|macaron|magnum|donut|cake.?pop|brownie|muffin/i.test(item)) return `${n} × ${item}`;
    return item;
  };
  const lines = (ln ?? []) as ServiceLine[];
  const paths = (insp ?? []).map((i) => i.file_path as string);
  const { data: signed } = paths.length ? await supabase.storage.from(PROOF_BUCKET).createSignedUrls(paths, 7 * 24 * 3600) : { data: [] };
  const photos = (signed ?? []).map((x) => x.signedUrl).filter(Boolean) as string[];

  const defaultDelivery = e.delivery_at ? `${formatDate(e.event_date)} à ${toLocalTime(e.delivery_at)}`
    : e.setup_at ? `${formatDate(e.event_date)} à ${toLocalTime(e.setup_at)}`
    : e.start_at ? `${formatDate(e.event_date)}, avant ${toLocalTime(e.start_at)}` : formatDate(e.event_date);

  const sheets = new Map<string, SupplierSheet>();
  const get = (key: string, x: Supplier | null, name: string) => {
    let s = sheets.get(key);
    if (!s) {
      s = { key, supplier: x?.name ?? name, contact: x?.contact_name ?? null, wa: waLink(x?.whatsapp ?? x?.phone), items: [], delivery: defaultDelivery, notes: [], responsable, text: "" };
      sheets.set(key, s);
    }
    return s;
  };

  // Formule : chaque partie faite par un prestataire (ex. « Gâteau et douceurs (Romaïsa) »)
  const f = packs.find((p) => p.id === e.formula_id);
  for (const sec of f?.included ?? []) {
    const who = sec.section.match(/\(([^)]+)\)/)?.[1]?.trim();
    if (!who || /bohemia/i.test(who)) continue;
    const x = suppliers.find((s) => norm(s.name).includes(norm(who)) || norm(who).includes(norm(s.name))) ?? null;
    const sh = get(x ? `sup-${x.id}` : `f-${norm(who)}`, x, who);
    sh.items.push(...sec.items.map((label) => ({ label: withQty(label) })));
    sh.notes.push(`Formule ${f!.name}${e.kids ? ` · ${e.kids} enfants` : ""}`);
  }

  // Prestations ajoutées sur l'événement. Une ligne « formule » (ex. Happy Midway chez Romaïsa) n'est pas répétée :
  // le détail vient déjà de la formule ; on garde seulement sa note (prénom, thème, fourrage…).
  const pids = lines.map((l) => l.product_id).filter(Boolean) as string[];
  const { data: prods } = pids.length ? await supabase.from("supplier_products").select("id, formula_code").in("id", pids) : { data: [] };
  const fromFormula = new Set((prods ?? []).filter((p) => p.formula_code).map((p) => p.id as string));
  const lineLabel = (l: ServiceLine) => {
    const q = Number(l.qty);
    if (n && /cake design|g[aâ]teau/i.test(l.label) && q <= 1) return withQty(l.label);
    if (n && q <= 1 && /pop.?cake|sabl|cupcake|cookie|macaron|magnum|donut|cake.?pop|brownie|muffin/i.test(l.label)) return `${n} × ${l.label}`;
    return `${q} × ${l.label}`;
  };
  for (const v of (svc ?? []) as EventService[]) {
    const x = suppliers.find((s) => s.id === v.supplier_id) ?? null;
    const sh = get(`sup-${v.supplier_id}`, x, "Prestataire");
    const hasFormulaItems = sh.items.length > 0;
    const ls = lines.filter((l) => l.service_id === v.id);
    for (const l of ls) {
      if (hasFormulaItems && l.product_id && fromFormula.has(l.product_id)) { if (l.note) sh.notes.push(l.note); continue; }
      if (hasFormulaItems && sh.items.some((it) => it.label.toLowerCase().includes(l.label.toLowerCase()))) { if (l.note) sh.notes.push(l.note); continue; }
      sh.items.push({ label: lineLabel(l), note: l.note });
    }
    if (ls.length) { /* lignes traitées ci-dessus */ }
    else if (v.description) sh.items.push({ label: v.description });
    if (v.service_date || v.service_time) sh.delivery = `${formatDate(v.service_date ?? e.event_date)}${v.service_time ? ` à ${hhmm(v.service_time)}` : ""}`;
    if (v.notes) sh.notes.push(v.notes);
  }

  // Activités et stands choisis (ex. stand crêpes → Mouna, burger → Mehdi, glace → Mondolina). Ceux de Bohemia : pas de fiche.
  const [{ data: acts }, { data: cat }] = await Promise.all([
    supabase.from("event_activities").select("code, qty, note").eq("event_id", e.id),
    supabase.from("activity_catalog").select("code, name, emoji, category, made_by"),
  ]);
  for (const a of acts ?? []) {
    const c = (cat ?? []).find((x) => x.code === a.code);
    const who = (c?.made_by as string | null) ?? null;
    if (!c || !who || /bohemia/i.test(who)) continue;
    const x = suppliers.find((s) => norm(s.name).includes(norm(who)) || norm(who).includes(norm(s.name))) ?? null;
    const sh = get(x ? `sup-${x.id}` : `f-${norm(who)}`, x, who);
    const label = `${c.emoji ? `${c.emoji} ` : ""}${c.name}${c.category === "stand" || c.category === "atelier" ? ` — ${a.qty} personnes` : ""}`;
    if (sh.items.some((it) => it.label.toLowerCase().includes(String(c.name).toLowerCase()))) continue;
    sh.items.push({ label, note: (a.note as string | null) ?? undefined });
  }

  const out = [...sheets.values()];
  for (const sh of out) {
    sh.notes = [...new Set(sh.notes)];
    sh.text = [
      `Bonjour ${sh.contact ?? sh.supplier},`,
      `Fiche Bohemia Events${e.name ? ` · ${e.name}` : ""}`,
      e.child_name ? `🎂 ${e.child_name}${e.child_age ? `, ${e.child_age} ans` : ""}` : e.child_age ? `🎂 ${e.child_age} ans` : null,
      e.theme ? `🎨 Thème : ${e.theme}` : null,
      `🚚 Livraison : ${sh.delivery}`,
      e.address ? `📍 ${e.address}` : null,
      e.kids ? `👧 ${e.kids} enfants` : e.guests ? `👥 ${e.guests} personnes` : null,
      "",
      ...sh.items.map((i) => `• ${i.label}${i.note ? `\n   ${i.note}` : ""}`),
      sh.notes.length ? `\n${sh.notes.join("\n")}` : null,
      `\nVotre contact chez Bohemia : ${responsable}`,
      photos.length ? `\nPhoto d'inspiration : ${photos[0]}` : null,
      `\nMerci de confirmer 🙏`,
    ].filter((l) => l !== null).join("\n");
  }
  return { sheets: out, photos };
}
