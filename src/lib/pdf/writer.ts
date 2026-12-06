import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";

/** Couleurs Bohemia (pas de jaune). */
export const PINK = rgb(0.898, 0.224, 0.608);
export const BLUE = rgb(0.122, 0.663, 0.788);
export const INK = rgb(0.17, 0.16, 0.15);
export const GREY = rgb(0.45, 0.43, 0.42);
export const LIGHT = rgb(0.96, 0.94, 0.92);
export const ROSE_BG = rgb(0.992, 0.965, 0.969);
export const ROSE_LINE = rgb(0.906, 0.788, 0.812);

/** Les polices standard des PDF ne connaissent que l'alphabet latin : on remplace le reste. */
export function safe(text: string | null | undefined): string {
  return (text ?? "")
    .replace(/[    ]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/→/g, "->")
    .replace(/[✓✔]/g, "v")
    .replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ€ŒœŸ]/g, "");
}

export const dh2 = (n: number | string | null | undefined) =>
  `${safe(new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n ?? 0)))} DH`;

export class PdfWriter {
  doc!: PDFDocument;
  page!: PDFPage;
  font!: PDFFont;
  bold!: PDFFont;
  italic!: PDFFont;
  readonly w = 595.28;
  readonly h = 841.89;
  readonly m = 42;
  y = 0;
  footer: ((p: PDFPage, n: number) => void) | null = null;

  static async create(title: string) {
    const p = new PdfWriter();
    p.doc = await PDFDocument.create();
    p.doc.setTitle(safe(title));
    p.doc.setProducer("Bohemia OS");
    p.doc.setCreator("Bohemia OS");
    p.font = await p.doc.embedFont(StandardFonts.Helvetica);
    p.bold = await p.doc.embedFont(StandardFonts.HelveticaBold);
    p.italic = await p.doc.embedFont(StandardFonts.HelveticaOblique);
    p.newPage();
    return p;
  }

  newPage() {
    this.page = this.doc.addPage([this.w, this.h]);
    this.y = this.h - this.m;
  }

  get inner() { return this.w - 2 * this.m; }

  ensure(space: number) {
    if (this.y - space < this.m + 30) this.newPage();
  }

  /** Découpe un texte en lignes qui tiennent dans la largeur. */
  wrap(text: string, size: number, width: number, font = this.font): string[] {
    const out: string[] = [];
    for (const para of safe(text).split("\n")) {
      const words = para.split(/\s+/);
      let line = "";
      for (const w of words) {
        const t = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(t, size) <= width) { line = t; continue; }
        if (line) out.push(line);
        // mot trop long : on le coupe
        let rest = w;
        while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
          let i = rest.length - 1;
          while (i > 1 && font.widthOfTextAtSize(rest.slice(0, i), size) > width) i--;
          out.push(rest.slice(0, i));
          rest = rest.slice(i);
        }
        line = rest;
      }
      out.push(line);
    }
    return out;
  }

  text(text: string, opts: { size?: number; font?: PDFFont; color?: RGB; x?: number; width?: number; gap?: number; align?: "left" | "right" | "center" } = {}) {
    const size = opts.size ?? 10;
    const font = opts.font ?? this.font;
    const x = opts.x ?? this.m;
    const width = opts.width ?? this.inner - (x - this.m);
    const lead = size * 1.3;
    for (const line of this.wrap(text, size, width, font)) {
      this.ensure(lead);
      const lw = font.widthOfTextAtSize(line, size);
      const dx = opts.align === "right" ? width - lw : opts.align === "center" ? (width - lw) / 2 : 0;
      this.page.drawText(line, { x: x + dx, y: this.y - size, size, font, color: opts.color ?? INK });
      this.y -= lead;
    }
    this.y -= opts.gap ?? 0;
  }

  /** Texte sur une seule ligne à une position précise (sans déplacer le curseur). */
  at(text: string, x: number, y: number, size = 10, font = this.font, color: RGB = INK, align: "left" | "right" = "left") {
    const t = safe(text);
    const dx = align === "right" ? -font.widthOfTextAtSize(t, size) : 0;
    this.page.drawText(t, { x: x + dx, y, size, font, color });
  }

  rule(color: RGB = INK, thickness = 1, gap = 6) {
    this.ensure(gap * 2);
    this.page.drawLine({ start: { x: this.m, y: this.y }, end: { x: this.w - this.m, y: this.y }, thickness, color });
    this.y -= gap;
  }

  box(x: number, y: number, w: number, h: number, fill?: RGB, border?: RGB) {
    this.page.drawRectangle({ x, y, width: w, height: h, color: fill, borderColor: border, borderWidth: border ? 0.8 : 0 });
  }

  async image(bytes: Uint8Array, kind: "png" | "jpg"): Promise<PDFImage> {
    return kind === "png" ? this.doc.embedPng(bytes) : this.doc.embedJpg(bytes);
  }

  async save(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      this.footer?.(p, i + 1);
      const t = `${i + 1} / ${pages.length}`;
      p.drawText(t, { x: this.w - this.m - this.font.widthOfTextAtSize(t, 8), y: 18, size: 8, font: this.font, color: GREY });
    });
    return this.doc.save();
  }
}

/** Logo du site (servi depuis /public) ; si absent, le document reste lisible sans lui. */
export async function fetchLogo(origin: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(`${origin}/logo-bohemia.png`, { cache: "force-cache" });
    if (!r.ok) return null;
    return new Uint8Array(await r.arrayBuffer());
  } catch {
    return null;
  }
}

export function pdfResponse(bytes: Uint8Array, filename: string) {
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename.replace(/[^\w.-]+/g, "-")}"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
}
