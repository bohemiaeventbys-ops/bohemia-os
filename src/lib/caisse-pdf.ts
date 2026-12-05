import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { ATTACH, INVOICE, KIND, type AttachmentKind, type CashLine } from "./caisse";

export type Company = { legal_name?: string | null; company_name?: string | null; address?: string | null; phone?: string | null; email?: string | null; ice?: string | null; rc?: string | null; if_number?: string | null };

// Les polices standard des PDF ne connaissent que l'alphabet latin (Windows-1252) : le reste est remplacé.
const CP1252 = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
function clean(s: string | null | undefined): string {
  return (s ?? "").replace(/[   ]/g, " ").replace(/[‐‑−]/g, "-")
    .split("").map((c) => (c.charCodeAt(0) <= 0xff && c.charCodeAt(0) >= 0x20) || CP1252.includes(c) ? c : c === "\n" ? " " : "?").join("");
}
const n2 = (v: number) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v).replace(/[  ]/g, " ");
const dateFr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const TENS = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];
function below100(n: number): string {
  if (n <= 16) return UNITS[n];
  if (n < 20) return `dix-${UNITS[n - 10]}`;
  const t = Math.floor(n / 10), u = n % 10;
  if (t === 7 || t === 9) return `${TENS[t]}-${below100(10 + u)}`.replace("soixante-onze", "soixante et onze");
  if (u === 0) return t === 8 ? "quatre-vingts" : TENS[t];
  if (u === 1 && t !== 8) return `${TENS[t]} et un`;
  return `${TENS[t]}-${UNITS[u]}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const head = h === 0 ? "" : h === 1 ? "cent" : `${UNITS[h]} cent${r === 0 ? "s" : ""}`;
  return [head, r ? below100(r) : ""].filter(Boolean).join(" ");
}
/** 1 250,50 → « mille deux cent cinquante dirhams et cinquante centimes » */
export function amountInWords(v: number): string {
  const total = Math.round(v * 100);
  const dh = Math.floor(total / 100), cts = total % 100;
  const words = (n: number): string => {
    if (n === 0) return "zéro";
    const parts: string[] = [];
    const m = Math.floor(n / 1_000_000), k = Math.floor((n % 1_000_000) / 1000), r = n % 1000;
    if (m) parts.push(`${below1000(m)} million${m > 1 ? "s" : ""}`);
    if (k) parts.push(k === 1 ? "mille" : `${below1000(k).replace(/cents$/, "cent")} mille`);
    if (r) parts.push(below1000(r));
    return parts.join(" ");
  };
  return `${words(dh)} dirham${dh > 1 ? "s" : ""}${cts ? ` et ${words(cts)} centime${cts > 1 ? "s" : ""}` : ""}`;
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of clean(text).split(/\s*\|\s*/)) {
    let line = "";
    for (const w of para.split(" ")) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = w; } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** Reçu numéroté (entrée client) ou bon de sortie de caisse numéroté (toute sortie). */
export async function cashPdf(l: CashLine, company: Company | null, registerName: string, attachments: { kind: AttachmentKind; file_name: string | null }[]) {
  const doc = await PDFDocument.create();
  const page: PDFPage = doc.addPage([595.28, 841.89]); // A4
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.17, 0.16, 0.14), muted = rgb(0.45, 0.42, 0.38), beige = rgb(0.96, 0.93, 0.87), line = rgb(0.85, 0.81, 0.75);
  const W = 595.28, M = 48;
  let y = 841.89 - M;
  const text = (s: string, x: number, yy: number, size = 10, f = regular, color = ink) => page.drawText(clean(s), { x, y: yy, size, font: f, color });

  const receipt = l.kind === "client";
  const isOut = l.direction === "sortie";
  const title = receipt ? "REÇU DE PAIEMENT EN ESPÈCES" : isOut ? "BON DE SORTIE DE CAISSE" : "PIÈCE DE CAISSE (ENTRÉE)";
  const name = company?.legal_name || company?.company_name || "Bohemia Events";

  // En-tête
  page.drawRectangle({ x: 0, y: y - 70, width: W, height: 118, color: beige });
  text(name, M, y - 8, 18, bold);
  const coords = [company?.address, [company?.phone, company?.email].filter(Boolean).join(" · "),
    [company?.ice && `ICE ${company.ice}`, company?.rc && `RC ${company.rc}`, company?.if_number && `IF ${company.if_number}`].filter(Boolean).join(" · ")].filter(Boolean) as string[];
  coords.forEach((c, i) => text(c, M, y - 26 - i * 12, 9, regular, muted));
  const right = (s: string, yy: number, size = 10, f = regular, color = ink) => text(s, W - M - f.widthOfTextAtSize(clean(s), size), yy, size, f, color);
  right(title, y - 8, 12, bold);
  right(`N° ${l.doc_number ?? "—"}`, y - 26, 12, bold);
  right(`Date : ${dateFr(l.op_date)}`, y - 42, 10);
  right(`Réf. caisse : ${l.reference}`, y - 56, 9, regular, muted);
  y -= 110;

  // Montant
  page.drawRectangle({ x: M, y: y - 62, width: W - 2 * M, height: 62, borderColor: line, borderWidth: 1, color: rgb(1, 1, 1) });
  text("Montant", M + 14, y - 20, 9, regular, muted);
  text(`${n2(l.amount)} DH`, M + 14, y - 44, 22, bold);
  const words = wrap(`Soit : ${amountInWords(l.amount)}`, regular, 9, 260);
  words.slice(0, 3).forEach((w, i) => text(w, W - M - 274, y - 22 - i * 12, 9, regular, muted));
  y -= 90;

  // Détails
  const rows: [string, string][] = [];
  if (receipt) {
    rows.push(["Reçu de", l.client_name ?? l.beneficiary ?? "—"]);
    rows.push(["Objet", `${l.client_payment_type === "solde" ? "Solde" : "Acompte"} : ${l.motif}`]);
  } else if (isOut) {
    rows.push(["Payé à", l.supplier_name ?? l.employee_name ?? l.client_name ?? l.beneficiary ?? "—"]);
    rows.push(["Nature", KIND[l.kind].fr]);
    rows.push(["Motif", l.motif]);
  } else {
    rows.push(["Nature", KIND[l.kind].fr]);
    rows.push(["Motif", l.motif]);
  }
  if (l.event_name) rows.push(["Événement", l.event_name]);
  if (l.activity) rows.push(["Activité", l.activity]);
  rows.push(["Mode de paiement", "Espèces"]);
  rows.push(["Caisse", registerName]);
  if (l.kind === "depense" && l.invoice_status) rows.push(["Facture", INVOICE[l.invoice_status].fr + (l.no_invoice_reason ? ` (${l.no_invoice_reason})` : "")]);
  if (l.kind === "retrait_banque" || l.kind === "depot_banque") rows.push(["Remarque", "Transfert entre banque et caisse : hors chiffre d'affaires et hors charges"]);
  if (isOut) rows.push(["Pièces jointes", attachments.length ? attachments.map((a) => ATTACH[a.kind].fr).join(", ") : "Aucune pour l'instant"]);
  if (l.note) rows.push(["Note", l.note]);

  for (const [k, v] of rows) {
    const lines = wrap(v, regular, 10.5, W - 2 * M - 150);
    text(k, M, y, 9, bold, muted);
    lines.forEach((w, i) => text(w, M + 150, y - i * 14, 10.5));
    const last = y - (Math.max(1, lines.length) - 1) * 14;
    page.drawLine({ start: { x: M, y: last - 7 }, end: { x: W - M, y: last - 7 }, thickness: 0.5, color: line });
    y = last - 22;
  }

  // Signatures
  y -= 30;
  const half = (W - 2 * M - 20) / 2;
  const sign = (label: string, x: number) => {
    page.drawRectangle({ x, y: y - 80, width: half, height: 80, borderColor: line, borderWidth: 1, borderDashArray: [3, 3] });
    text(label, x + 10, y - 16, 9, bold, muted);
  };
  sign(receipt ? "Reçu par (Bohemia)" : "Remis par (caisse)", M);
  sign(receipt ? "Remis par (client)" : "Reçu par (bénéficiaire)", M + half + 20);

  text(`Saisi par ${l.author_name ?? "—"}${l.posted_at ? ` · enregistré le ${dateFr(l.posted_at.slice(0, 10))}` : ""}`, M, 40, 8, regular, muted);
  text("Document généré par Bohemia OS", W - M - regular.widthOfTextAtSize("Document généré par Bohemia OS", 8), 40, 8, regular, muted);
  return doc.save();
}

export const pdfFileName = (l: Pick<CashLine, "doc_number" | "reference" | "kind">) => `${l.doc_number ?? l.reference}${l.kind === "client" ? "-recu" : "-bon-de-sortie"}.pdf`;
