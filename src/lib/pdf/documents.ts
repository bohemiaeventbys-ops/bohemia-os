import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatDate } from "@/lib/dates";
import type { Client, Company, Quote, QuoteLine } from "@/lib/clients";
import type { EventRow } from "@/lib/types";
import { loadContractDoc, CONTRACT_BOXES } from "@/lib/contract-data";
import { BLUE, GREY, INK, LIGHT, PINK, ROSE_BG, ROSE_LINE, PdfWriter, dh2, fetchLogo, safe } from "./writer";

function companyFooter(p: PdfWriter, company: Company | null) {
  p.footer = (page) => {
    page.drawRectangle({ x: 0, y: 0, width: p.w, height: 8, color: PINK });
    const parts = [company?.legal_name ?? "Bohemia Events", company?.ice && `ICE ${company.ice}`, company?.if_number && `IF ${company.if_number}`, company?.rc && `RC ${company.rc}`, company?.phone].filter(Boolean).join(" · ");
    page.drawText(safe(parts), { x: p.m, y: 18, size: 7.5, font: p.font, color: GREY });
  };
}

/** Devis en PDF : mêmes informations que la page « Imprimer ». Lecture avec les droits de la personne (RLS). */
export async function quotePdf(supabase: SupabaseClient, id: string, origin: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const { data: q } = await supabase.from("quotes").select("*").eq("id", id).maybeSingle<Quote>();
  if (!q) return null;
  const [{ data: ln }, { data: company }, { data: client }, { data: event }] = await Promise.all([
    supabase.from("quote_lines").select("*").eq("quote_id", id).order("sort_order"),
    supabase.from("company_settings").select("*").single<Company>(),
    q.client_id ? supabase.from("clients").select("*").eq("id", q.client_id).maybeSingle<Client>() : Promise.resolve({ data: null }),
    q.event_id ? supabase.from("events").select("*").eq("id", q.event_id).maybeSingle<EventRow>() : Promise.resolve({ data: null }),
  ]);
  const lines = (ln ?? []) as QuoteLine[];
  const p = await PdfWriter.create(`Devis ${q.number}`);
  companyFooter(p, company);

  // En-tête
  const logo = await fetchLogo(origin);
  const top = p.y;
  if (logo) {
    try { const img = await p.image(logo, "png"); const h = 56; p.page.drawImage(img, { x: p.m, y: top - h, width: (img.width / img.height) * h, height: h }); } catch { /* logo illisible */ }
  } else p.at("BOHEMIA EVENTS", p.m, top - 24, 18, p.bold, INK);
  p.at(`Devis ${q.number}`, p.w - p.m, top - 18, 18, p.bold, BLUE, "right");
  p.at(`Casablanca, le ${formatDate(q.issue_date)}`, p.w - p.m, top - 34, 9, p.font, GREY, "right");
  if (q.valid_until) p.at(`Valable jusqu'au ${formatDate(q.valid_until)}`, p.w - p.m, top - 46, 8, p.font, GREY, "right");
  p.y = top - 64;
  p.page.drawRectangle({ x: p.m, y: p.y, width: p.inner, height: 3, color: PINK });
  p.y -= 14;
  p.text(company?.legal_name ?? "BOHEMIA EVENTS SARL", { size: 10, font: p.bold });
  if (company?.address) p.text(company.address, { size: 8, font: p.italic, color: GREY });
  if (company?.phone) p.text(`Téléphone : ${company.phone}`, { size: 8, color: GREY });
  if (company?.ice) p.text(`ICE : ${company.ice}`, { size: 8, color: GREY, gap: 8 });

  // Client + événement
  const colW = (p.inner - 14) / 2;
  const blockTop = p.y;
  const cLines = [client?.name ?? event?.client_name ?? "-", client?.contact_name, [client?.address, client?.city].filter(Boolean).join(", "), client?.phone ?? event?.client_phone, client?.ice && `ICE : ${client.ice}`].filter(Boolean) as string[];
  const eLines = event ? [event.name, formatDate(event.event_date), event.address].filter(Boolean) as string[] : [];
  const bh = 22 + Math.max(cLines.length, eLines.length) * 12;
  p.box(p.m, blockTop - bh, colW, bh, LIGHT);
  p.at("CLIENT", p.m + 10, blockTop - 14, 7.5, p.bold, GREY);
  cLines.forEach((t, i) => p.at(t.slice(0, 70), p.m + 10, blockTop - 28 - i * 12, i === 0 ? 10.5 : 9, i === 0 ? p.bold : p.font));
  if (eLines.length) {
    p.box(p.m + colW + 14, blockTop - bh, colW, bh, LIGHT);
    p.at("ÉVÉNEMENT", p.m + colW + 24, blockTop - 14, 7.5, p.bold, GREY);
    eLines.forEach((t, i) => p.at(t.slice(0, 70), p.m + colW + 24, blockTop - 28 - i * 12, i === 0 ? 10.5 : 9, i === 0 ? p.bold : p.font));
  }
  p.y = blockTop - bh - 16;

  p.text(q.title, { size: 13, font: p.bold, gap: 2 });
  if (q.intro) p.text(q.intro, { size: 9, color: GREY, gap: 4 });

  // Lignes
  const cx = { qty: p.w - p.m - 200, pu: p.w - p.m - 100, tot: p.w - p.m };
  const header = () => {
    p.ensure(24);
    p.at("DÉSIGNATION", p.m, p.y - 10, 7.5, p.bold, GREY);
    p.at("QTÉ", cx.qty, p.y - 10, 7.5, p.bold, GREY, "right");
    p.at("P.U. HT", cx.pu, p.y - 10, 7.5, p.bold, GREY, "right");
    p.at("TOTAL HT", cx.tot, p.y - 10, 7.5, p.bold, GREY, "right");
    p.y -= 16;
    p.rule(INK, 1.2, 6);
  };
  header();
  let section: string | null | undefined;
  for (const l of lines) {
    if (l.section && l.section !== section) {
      p.ensure(30);
      p.y -= 4;
      p.text(l.section.toUpperCase(), { size: 8, font: p.bold, color: PINK, gap: 2 });
    }
    section = l.section;
    const labelW = cx.qty - p.m - 50;
    const labelLines = p.wrap(l.label, 9.5, labelW, p.bold);
    const detailLines = l.details ? p.wrap(l.details, 8, labelW) : [];
    const h = labelLines.length * 12 + detailLines.length * 10 + 6;
    p.ensure(h + 4);
    const y0 = p.y;
    labelLines.forEach((t, i) => p.at(t, p.m, y0 - 10 - i * 12, 9.5, p.bold));
    detailLines.forEach((t, i) => p.at(t, p.m, y0 - 10 - labelLines.length * 12 - i * 10, 8, p.font, GREY));
    p.at(String(Number(l.qty)), cx.qty, y0 - 10, 9.5, p.font, INK, "right");
    p.at(dh2(l.unit_price), cx.pu, y0 - 10, 9.5, p.font, INK, "right");
    p.at(dh2(Number(l.qty) * Number(l.unit_price)), cx.tot, y0 - 10, 9.5, p.bold, INK, "right");
    p.y = y0 - h;
    p.page.drawLine({ start: { x: p.m, y: p.y + 2 }, end: { x: p.w - p.m, y: p.y + 2 }, thickness: 0.4, color: ROSE_LINE });
  }

  // Totaux
  const gross = lines.reduce((a, l) => a + Number(l.qty) * Number(l.unit_price), 0);
  const rows: [string, number, boolean?][] = [
    ...(Number(q.discount_mad) > 0 ? [["Sous-total HT", gross], ["Remise", -Number(q.discount_mad)]] as [string, number][] : []),
    ...(Number(q.vat_rate) > 0
      ? [["Total HT", Number(q.subtotal_mad)], [`TVA ${Number(q.vat_rate)} %`, Number(q.vat_mad)], ["Total TTC", Number(q.total_mad), true]] as [string, number, boolean?][]
      : [["Total", Number(q.total_mad), true]] as [string, number, boolean?][]),
  ];
  p.y -= 8;
  for (const [k, v, strong] of rows) {
    p.ensure(18);
    if (strong) { p.page.drawLine({ start: { x: p.w - p.m - 200, y: p.y }, end: { x: p.w - p.m, y: p.y }, thickness: 1.2, color: INK }); p.y -= 4; }
    p.at(k, p.w - p.m - 200, p.y - 11, strong ? 11 : 9.5, strong ? p.bold : p.font, strong ? INK : GREY);
    p.at(dh2(v), p.w - p.m, p.y - 11, strong ? 11 : 9.5, strong ? p.bold : p.font, INK, "right");
    p.y -= strong ? 18 : 14;
  }

  // Conditions + bon pour accord
  const deposit = Math.round(Number(q.total_mad) * Number(q.deposit_pct)) / 100;
  p.y -= 10;
  p.ensure(120);
  const condTop = p.y;
  p.text("CONDITIONS", { size: 7.5, font: p.bold, color: GREY, width: colW });
  p.text(`Acompte à la commande : ${Number(q.deposit_pct)} % soit ${dh2(deposit)}`, { size: 9, font: p.bold, width: colW });
  if (q.terms) p.text(q.terms, { size: 8, color: GREY, width: colW });
  const after = p.y;
  p.box(p.m + colW + 14, condTop - 100, colW, 100, undefined, ROSE_LINE);
  p.at("BON POUR ACCORD", p.m + colW + 24, condTop - 14, 7.5, p.bold, GREY);
  p.at("Date, signature et mention « lu et approuvé »", p.m + colW + 24, condTop - 26, 7.5, p.font, GREY);
  p.y = Math.min(after, condTop - 110);

  if (company?.bank_name || company?.rib) {
    p.ensure(30);
    p.text([company?.bank_name && `Banque : ${company.bank_name}`, company?.rib && `RIB : ${company.rib}`].filter(Boolean).join(" · "), { size: 8, color: GREY });
  }
  return { bytes: await p.save(), name: `Devis-${q.number}.pdf` };
}

/** Contrat en PDF : cases du modèle Bohemia + conditions. */
export async function contractPdf(supabase: SupabaseClient, id: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const doc = await loadContractDoc(supabase, id);
  if (!doc) return null;
  const { c, company, val, paras } = doc;
  const p = await PdfWriter.create(`Contrat ${c.number}`);
  companyFooter(p, company);
  p.box(0, p.h - 92, p.w, 92, ROSE_BG);
  p.at("BOHEMIA EVENTS", p.m, p.h - 38, 18, p.bold);
  p.at("CONTRAT DE PRESTATION & LOCATION", p.m, p.h - 58, 12, p.bold);
  p.at("Décoration • Événementiel • Animation | Conditions particulières et accord du client", p.m, p.h - 74, 8, p.font, GREY);
  p.at(`N° ${c.number}`, p.w - p.m, p.h - 38, 9, p.font, GREY, "right");
  p.y = p.h - 108;

  const half = (p.inner - 12) / 2;
  let col = 0;
  let rowTop = p.y;
  let rowH = 0;
  for (const b of CONTRACT_BOXES.filter((x) => x.key !== "fait")) {
    const width = b.wide ? p.inner : half;
    if (b.wide && col === 1) { p.y = rowTop - rowH; col = 0; }
    if (col === 0) { rowTop = p.y; rowH = 0; }
    const x = p.m + (col === 1 ? half + 12 : 0);
    const label = p.wrap(b.label, 8, width, p.bold);
    const body = p.wrap(val(b.key) || " ", 9, width - 10);
    const h = label.length * 10 + Math.max(body.length, b.rows ?? 1) * 11.5 + 12;
    if (rowTop - h < p.m + 40) { p.newPage(); rowTop = p.y; rowH = 0; }
    label.forEach((t, i) => p.at(t, x, rowTop - 9 - i * 10, 8, p.bold));
    const boxH = Math.max(body.length, b.rows ?? 1) * 11.5 + 6;
    p.box(x, rowTop - label.length * 10 - 4 - boxH, width, boxH, ROSE_BG, ROSE_LINE);
    body.forEach((t, i) => p.at(t, x + 5, rowTop - label.length * 10 - 14 - i * 11.5, 9));
    rowH = Math.max(rowH, h);
    if (b.wide || col === 1) { p.y = rowTop - rowH; col = 0; } else col = 1;
  }
  if (col === 1) p.y = rowTop - rowH;
  p.y -= 6;
  for (const para of paras) p.text(para.replace(/\*\*/g, ""), { size: 8, gap: 3 });
  p.ensure(130);
  p.y -= 6;
  p.text(`Fait à / le : ${val("fait")}`, { size: 9, font: p.bold });
  p.text("[ ] Lu et approuvé : contrat et devis référencé", { size: 9, gap: 6 });
  const sTop = p.y;
  ["Signature du client", "Signature Bohemia Events"].forEach((w, i) => {
    const x = p.m + i * (half + 12);
    p.at(w, x, sTop - 9, 8.5, p.bold);
    p.box(x, sTop - 90, half, 76, undefined, ROSE_LINE);
  });
  p.y = sTop - 100;
  return { bytes: await p.save(), name: `Contrat-${c.number}.pdf` };
}
