import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ATTACH, INVOICE, KIND, counterpart, type AttachmentKind, type CashLine } from "./caisse";
import { pdfFileName } from "./caisse-pdf";

export type ExportAtt = { id: string; movement_id: string; kind: AttachmentKind; path: string; file_name: string | null; mime: string | null };

/** Nom de la pièce dans le ZIP (repris tel quel dans l'export, pour retrouver chaque justificatif). */
export function attName(l: Pick<CashLine, "op_date" | "reference">, a: ExportAtt, i: number) {
  const ext = (a.path.split(".").pop() ?? "jpg").toLowerCase();
  return `pieces/${l.op_date}_${l.reference}_${a.kind}_${i + 1}.${ext}`;
}

export async function loadPeriod(supabase: SupabaseClient, registerId: string, from: string, to: string) {
  const dayBefore = new Date(`${from}T12:00:00Z`);
  dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
  const [{ data: rows, error }, { data: opening }, { data: closing }, { data: reg }] = await Promise.all([
    supabase.rpc("cash_journal", { p_register: registerId, p_from: from, p_to: to }),
    supabase.rpc("cash_balance", { p_register: registerId, p_until: dayBefore.toISOString().slice(0, 10) }),
    supabase.rpc("cash_balance", { p_register: registerId, p_until: to }),
    supabase.from("cash_registers").select("*").eq("id", registerId).single(),
  ]);
  if (error) throw new Error(error.message);
  const lines = ((rows ?? []) as CashLine[]).filter((l) => l.status === "definitif").map((l) => ({ ...l, amount: Number(l.amount) }))
    .sort((a, b) => (a.op_date === b.op_date ? (a.posted_at ?? a.created_at).localeCompare(b.posted_at ?? b.created_at) : a.op_date.localeCompare(b.op_date)));
  const ids = lines.map((l) => l.id);
  const atts: ExportAtt[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("cash_attachments").select("id, movement_id, kind, path, file_name, mime").in("movement_id", ids.slice(i, i + 200)).order("created_at");
    atts.push(...((data ?? []) as ExportAtt[]));
  }
  return { lines, atts, opening: Number(opening ?? 0), closing: Number(closing ?? 0), reg };
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const num = (n: number) => n.toFixed(2).replace(".", ",");
const fr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** CSV (point-virgule, virgule décimale, UTF-8 avec BOM) : s'ouvre directement dans Excel. */
export function journalCsv(p: Awaited<ReturnType<typeof loadPeriod>>, from: string, to: string) {
  const head = ["Date", "Référence", "N° reçu / bon", "Type", "Activité", "Motif", "Client / fournisseur / bénéficiaire", "Événement",
    "Entrée (DH)", "Sortie (DH)", "Solde (DH)", "Transfert banque", "Facture", "Justificatifs (fichiers du ZIP)", "PDF", "Saisi par"];
  const out: string[][] = [];
  out.push([`Caisse : ${p.reg?.name ?? ""} (${p.reg?.company_name ?? ""})`]);
  out.push([`Période du ${fr(from)} au ${fr(to)}`]);
  out.push([]);
  out.push(head);
  out.push([fr(from), "", "", "Solde d'ouverture", "", "", "", "", "", "", num(p.opening)]);
  let bal = p.opening;
  for (const l of p.lines) {
    bal += l.direction === "entree" ? l.amount : -l.amount;
    const mine = p.atts.filter((a) => a.movement_id === l.id);
    out.push([
      fr(l.op_date), l.reference, l.doc_number ?? "", KIND[l.kind].fr, l.activity ?? "", l.motif, counterpart(l) ?? "", l.event_name ?? "",
      l.direction === "entree" ? num(l.amount) : "", l.direction === "sortie" ? num(l.amount) : "", num(bal),
      l.kind === "retrait_banque" || l.kind === "depot_banque" ? "Oui (hors CA et charges)" : "",
      l.invoice_status ? INVOICE[l.invoice_status].fr : "",
      mine.map((a, i) => `${ATTACH[a.kind].fr} : ${attName(l, a, i)}`).join(" | "),
      l.doc_number ? `documents/${pdfFileName(l)}` : "", l.author_name ?? "",
    ]);
  }
  out.push([fr(to), "", "", "Solde de clôture", "", "", "", "", "", "", num(p.closing)]);
  const entries = p.lines.filter((l) => l.direction === "entree"), exits = p.lines.filter((l) => l.direction === "sortie");
  const t = (arr: CashLine[]) => arr.reduce((a, l) => a + l.amount, 0);
  const tr = (arr: CashLine[]) => t(arr.filter((l) => l.kind === "retrait_banque" || l.kind === "depot_banque"));
  out.push([]);
  out.push(["Total entrées", "", "", "", "", "", "", "", num(t(entries))]);
  out.push(["dont retraits bancaires (transferts)", "", "", "", "", "", "", "", num(tr(entries))]);
  out.push(["Total sorties", "", "", "", "", "", "", "", "", num(t(exits))]);
  out.push(["dont dépôts bancaires (transferts)", "", "", "", "", "", "", "", "", num(tr(exits))]);
  return "﻿" + out.map((r) => r.map(csvCell).join(";")).join("\r\n");
}
