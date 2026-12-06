import "server-only";
import QRCode from "qrcode";
import { rgb } from "pdf-lib";
import { GREY, INK, PINK, PdfWriter, safe } from "./writer";

export interface Label { ref: string; name: string; sub?: string | null }

const MM = 72 / 25.4;

/** Planche A4 de 24 étiquettes (3 × 8, 70 × 37 mm) : QR code (référence seule), nom court, référence lisible. */
export async function labelsPdf(labels: Label[]): Promise<Uint8Array> {
  const p = await PdfWriter.create("Étiquettes matériel Bohemia");
  const cols = 3, rows = 8;
  const w = 70 * MM, h = 37.125 * MM;
  const x0 = (p.w - cols * w) / 2, y0 = p.h;
  labels.forEach((lab, idx) => {
    const k = idx % (cols * rows);
    if (idx > 0 && k === 0) p.newPage();
    const c = k % cols, r = Math.floor(k / cols);
    const x = x0 + c * w, y = y0 - (r + 1) * h;
    // repère de découpe léger
    p.page.drawRectangle({ x: x + 2, y: y + 2, width: w - 4, height: h - 4, borderColor: rgb(0.88, 0.85, 0.83), borderWidth: 0.3 });
    const qr = QRCode.create(lab.ref, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    const side = h - 10 * MM / 2.2;
    const cell = side / (n + 2);
    const qx = x + 6, qy = y + (h - side) / 2;
    p.page.drawRectangle({ x: qx, y: qy, width: side, height: side, color: rgb(1, 1, 1) });
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (qr.modules.data[i * n + j]) p.page.drawRectangle({ x: qx + (j + 1) * cell, y: qy + side - (i + 2) * cell, width: cell, height: cell, color: INK });
    }
    const tx = qx + side + 6, tw = x + w - tx - 6;
    const name = p.wrap(lab.name, 9.5, tw, p.bold).slice(0, 3);
    name.forEach((t, i) => p.page.drawText(t, { x: tx, y: y + h - 16 - i * 11.5, size: 9.5, font: p.bold, color: INK }));
    if (lab.sub) p.page.drawText(safe(lab.sub).slice(0, 28), { x: tx, y: y + 22, size: 7, font: p.font, color: GREY });
    p.page.drawText(safe(lab.ref), { x: tx, y: y + 9, size: 13, font: p.bold, color: PINK });
  });
  p.footer = null;
  return p.doc.save();
}
