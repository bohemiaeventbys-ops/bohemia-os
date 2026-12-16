import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatDate, todayISO } from "@/lib/dates";
import type { Company } from "@/lib/clients";
import { collabSchedule, type Collab } from "@/lib/collab";
import { GREY, LIGHT, PdfWriter, dh2, safe } from "./writer";

/** Contrat de collaboration avec une influenceuse (lecture avec les droits de la personne : RLS). */
export async function collabPdf(supabase: SupabaseClient, id: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const [{ data: e }, { data: c }, { data: co }] = await Promise.all([
    supabase.from("events").select("id, name, event_date, city, address, client_id, client_name, client_phone").eq("id", id).maybeSingle(),
    supabase.from("event_collabs").select("*").eq("event_id", id).maybeSingle<Collab>(),
    supabase.from("company_settings").select("*").maybeSingle<Company>(),
  ]);
  if (!e || !c) return null;
  const { data: cl } = e.client_id ? await supabase.from("clients").select("name, phone, address, city").eq("id", e.client_id).maybeSingle() : { data: null };
  const who = (cl?.name as string | undefined) ?? e.client_name ?? "L'influenceuse";
  const p = await PdfWriter.create(`Contrat de collaboration ${who}`);
  p.footer = (page) => page.drawText(safe([co?.legal_name ?? "Bohemia Events", co?.ice && `ICE ${co.ice}`, co?.phone].filter(Boolean).join(" · ")), { x: p.m, y: 18, size: 7.5, font: p.font, color: GREY });
  p.box(0, p.h - 80, p.w, 80, LIGHT);
  p.at("CONTRAT DE COLLABORATION", p.m, p.h - 36, 16, p.bold);
  p.at(safe(`${co?.legal_name ?? "Bohemia Events"} × ${who}${c.instagram ? ` (${c.instagram})` : ""}`), p.m, p.h - 56, 10, p.font, GREY);
  p.y = p.h - 100;
  const h = (t: string) => { p.ensure(40); p.y -= 6; p.text(t, { size: 11, font: p.bold, gap: 3 }); };

  h("Entre les soussignés");
  p.text(`${co?.legal_name ?? "Bohemia Events"}${co?.address ? `, ${co.address}` : ""}${co?.ice ? `, ICE ${co.ice}` : ""}, ci-après « Bohemia »,`, { size: 10, gap: 2 });
  p.text(`et ${who}${c.instagram ? `, compte Instagram ${c.instagram}` : ""}${cl?.phone ?? e.client_phone ? `, tél. ${cl?.phone ?? e.client_phone}` : ""}, ci-après « l'influenceuse ».`, { size: 10, gap: 2 });

  h("1. Objet");
  p.text(`Collaboration « ${e.name} »${e.event_date ? ` le ${formatDate(e.event_date)}` : ""}${e.city ? ` à ${e.city}` : ""}.`, { size: 10, gap: 2 });

  h("2. Ce que Bohemia réalise");
  p.text(c.our_work || "À préciser.", { size: 10, gap: 2 });

  h("3. Ce que l'influenceuse publie en échange");
  p.text(c.her_part || "À préciser.", { size: 10, gap: 2 });

  h("4. Conditions financières");
  const offered = Math.max(Number(c.total_cost) - Number(c.client_amount), 0);
  p.text(`Valeur totale de la prestation : ${dh2(c.total_cost)}. Montant à la charge de l'influenceuse : ${dh2(c.client_amount)}${offered > 0 ? ` (soit ${dh2(offered)} offerts par Bohemia dans le cadre de la collaboration)` : ""}.`, { size: 10, gap: 2 });
  if (Number(c.client_amount) > 0) for (const x of collabSchedule(c)) p.text(`- ${x.n === 3 ? "Solde" : `Versement ${x.n}`} (${x.pct} %) : ${dh2(x.amount)}${x.paid ? ` - réglé le ${formatDate(x.paid)}` : ""}`, { size: 10, gap: 1 });

  h("5. Droits d'image et conditions");
  p.text("L'influenceuse autorise Bohemia à utiliser les photos et vidéos de la prestation sur ses réseaux et supports de communication, avec mention de son compte. Bohemia autorise l'influenceuse à publier les photos de la prestation en mentionnant Bohemia.", { size: 9.5, gap: 2 });
  if (c.terms) p.text(c.terms, { size: 10, gap: 2 });

  p.ensure(130);
  p.y -= 10;
  p.text(`Fait à Casablanca, le ${formatDate(c.signed_on ?? todayISO())}, en deux exemplaires.`, { size: 10, gap: 8 });
  const half = (p.inner - 12) / 2, top = p.y;
  ["Pour Bohemia", "L'influenceuse (lu et approuvé)"].forEach((w, i) => {
    const x = p.m + i * (half + 12);
    p.at(w, x, top - 9, 9, p.bold);
    p.box(x, top - 90, half, 74, undefined, GREY);
  });
  p.y = top - 100;
  return { bytes: await p.save(), name: `Contrat-collab-${who.slice(0, 30)}.pdf` };
}
