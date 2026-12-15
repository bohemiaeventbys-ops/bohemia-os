import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatDayLong, toLocalTime } from "@/lib/dates";
import { PROOF_BUCKET } from "@/lib/clients";
import { GREY, LIGHT, PdfWriter, safe } from "./writer";
import { rgb } from "pdf-lib";

const TERRA = rgb(0.651, 0.306, 0.212);
const IMG = /\.(png|jpe?g)$/i;

/**
 * Fiche technique en PDF pour l'équipe terrain : lieu, contact sur place, horaires, visuel validé,
 * matériel, consignes. AUCUN prix, aucun montant, aucune donnée client confidentielle.
 * Lecture avec les droits de la personne (RLS).
 */
export async function ficheTechniquePdf(supabase: SupabaseClient, id: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const { data: e } = await supabase.from("events")
    .select("id, name, event_type, event_date, address, city, load_at, delivery_at, setup_at, start_at, end_at, teardown_at, access_notes, site_contact_name, site_contact_phone, guests, kids, theme, notes")
    .eq("id", id).maybeSingle();
  if (!e || !e.event_date) return null;
  const [{ data: asg }, { data: lines }, { data: proofs }] = await Promise.all([
    supabase.from("event_assignments").select("role, mission, external_name, start_at, end_at, employees!event_assignments_employee_id_fkey(first_name), vehicles(name, plate)").eq("event_id", id).order("start_at", { nullsFirst: false }),
    supabase.from("event_items").select("qty, stock_items(name, ref_code, location)").eq("event_id", id).order("created_at"),
    supabase.from("design_proofs").select("title, version, file_path, preview_path").eq("event_id", id).eq("status", "valide").order("version", { ascending: false }),
  ]);

  const p = await PdfWriter.create(`Fiche technique ${e.name}`);
  p.footer = (page) => page.drawText(safe("Document équipe Bohemia Events · sans prix"), { x: p.m, y: 18, size: 7.5, font: p.font, color: GREY });
  p.box(0, p.h - 86, p.w, 86, LIGHT);
  p.at("FICHE TECHNIQUE", p.m, p.h - 32, 9, p.bold, TERRA);
  p.at(e.name ?? "Événement", p.m, p.h - 54, 18, p.bold);
  p.at(formatDayLong(e.event_date), p.m, p.h - 72, 10, p.font, GREY);
  p.y = p.h - 104;

  const title = (t: string) => { p.ensure(40); p.y -= 4; p.text(t.toUpperCase(), { size: 9, font: p.bold, color: TERRA, gap: 2 }); };
  const row = (k: string, v: string | null | undefined) => { if (!v) return; p.ensure(14); p.at(k, p.m, p.y - 10, 9.5, p.font, GREY); p.text(v, { x: p.m + 110, size: 10.5, font: p.bold, gap: 2 }); };

  title("Lieu");
  row("Adresse", (e.city && e.address?.toLowerCase().includes(e.city.toLowerCase()) ? e.address : [e.address, e.city].filter(Boolean).join(", ")) || "À renseigner");
  row("Contact sur place", [e.site_contact_name, e.site_contact_phone].filter(Boolean).join(" · ") || null);
  row("Invités", e.guests ? String(e.guests) : null);
  row("Enfants", e.kids ? String(e.kids) : null);
  row("Thème", e.theme);

  title("Horaires");
  const times: [string, string | null][] = [["Chargement", e.load_at], ["Livraison", e.delivery_at], ["Montage", e.setup_at], ["Début", e.start_at], ["Fin", e.end_at], ["Démontage", e.teardown_at]];
  const shown = times.filter(([, v]) => v);
  if (shown.length) shown.forEach(([k, v]) => row(k, toLocalTime(v)));
  else p.text("Horaires à renseigner.", { size: 10, color: GREY, gap: 2 });

  if (e.access_notes || e.notes) {
    title("Consignes");
    if (e.access_notes) p.text(e.access_notes, { size: 10.5, gap: 4 });
    if (e.notes) p.text(e.notes, { size: 10, color: GREY, gap: 2 });
  }

  type A = { role: string; mission: string | null; external_name: string | null; start_at: string | null; end_at: string | null; employees: { first_name: string } | null; vehicles: { name: string; plate: string | null } | null };
  const team = (asg ?? []) as unknown as A[];
  if (team.length) {
    title("Équipe");
    for (const a of team) {
      const when = a.start_at ? `${toLocalTime(a.start_at)}${a.end_at ? ` → ${toLocalTime(a.end_at)}` : ""}` : "";
      const who = a.employees?.first_name ?? a.external_name ?? "";
      const veh = a.vehicles ? ` · ${a.vehicles.name}${a.vehicles.plate ? ` (${a.vehicles.plate})` : ""}` : "";
      p.text(`${who} · ${a.mission || a.role}${when ? ` · ${when}` : ""}${veh}`, { size: 10, gap: 2 });
    }
  }

  type L = { qty: number; stock_items: { name: string; ref_code: string | null; location: string | null } | null };
  const items = (lines ?? []) as unknown as L[];
  title(`Matériel (${items.reduce((n, l) => n + (l.qty ?? 0), 0)} pièces)`);
  if (!items.length) p.text("Aucun matériel réservé pour l'instant.", { size: 10, color: GREY, gap: 2 });
  for (const l of items) {
    p.ensure(16);
    const y = p.y;
    p.box(p.m, y - 11, 9, 9, undefined, GREY);
    p.at(l.stock_items?.name ?? "Article", p.m + 16, y - 10, 10.5, p.bold);
    p.at([l.stock_items?.ref_code, l.stock_items?.location].filter(Boolean).join(" · "), p.m + 300, y - 10, 9, p.font, GREY);
    p.at(`x ${l.qty}`, p.w - p.m, y - 10, 11, p.bold, undefined, "right");
    p.y = y - 17;
  }

  // Visuel validé : la version la plus récente dont on a une image
  const proof = (proofs ?? []).find((x) => IMG.test(x.file_path ?? "") || IMG.test(x.preview_path ?? ""));
  if (proof) {
    const path = IMG.test(proof.file_path ?? "") ? proof.file_path : proof.preview_path;
    const { data: blob } = await supabase.storage.from(PROOF_BUCKET).download(path);
    if (blob) {
      try {
        const img = await p.image(new Uint8Array(await blob.arrayBuffer()), /\.png$/i.test(path) ? "png" : "jpg");
        const maxW = p.inner, maxH = 380;
        const r = Math.min(maxW / img.width, maxH / img.height, 1);
        p.ensure(img.height * r + 40);
        title(`Visuel validé · ${proof.title ?? "Design"} v${proof.version}`);
        p.page.drawImage(img, { x: p.m, y: p.y - img.height * r, width: img.width * r, height: img.height * r });
        p.y -= img.height * r + 8;
      } catch { /* image illisible : la fiche reste utilisable sans elle */ }
    }
  } else {
    title("Visuel validé");
    p.text("Pas encore de design validé.", { size: 10, color: GREY });
  }

  return { bytes: await p.save(), name: `Fiche-technique-${(e.name ?? "evenement").slice(0, 40)}.pdf` };
}
