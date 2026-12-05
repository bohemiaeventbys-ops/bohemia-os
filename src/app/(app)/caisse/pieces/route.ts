import { NextResponse, type NextRequest } from "next/server";
import { zipSync, strToU8 } from "fflate";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isValidISODate, startOfMonth, todayISO } from "@/lib/dates";
import { CASH_BUCKET } from "@/lib/caisse";
import { loadRegisters, pickRegister } from "@/lib/caisse-server";
import { attName, journalCsv, loadPeriod } from "@/lib/caisse-export";
import { cashPdf, pdfFileName } from "@/lib/caisse-pdf";

export const maxDuration = 60;

/** Tout pour le comptable en un fichier : bons de sortie et reçus PDF, tickets, factures, bordereaux, et le journal. Direction seule. */
export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s?.can("finance.view")) return new NextResponse("Réservé à la direction.", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const supabase = await createClient();
  const reg = pickRegister(await loadRegisters(supabase), sp.get("caisse"));
  if (!reg) return new NextResponse("Caisse introuvable.", { status: 404 });
  const today = todayISO();
  const from = isValidISODate(sp.get("du")) ? sp.get("du")! : startOfMonth(today);
  const to = isValidISODate(sp.get("au")) ? sp.get("au")! : today;
  const data = await loadPeriod(supabase, reg.id, from, to);
  const { data: company } = await supabase.from("company_settings").select("*").maybeSingle();

  const files: Record<string, Uint8Array> = {};
  files[`journal-caisse_${from}_${to}.csv`] = strToU8(journalCsv(data, from, to));
  const missing: string[] = [];
  for (const l of data.lines) {
    const mine = data.atts.filter((a) => a.movement_id === l.id);
    if (l.doc_number) {
      files[`documents/${pdfFileName(l)}`] = await cashPdf(l, { ...(company ?? {}), company_name: reg.company_name }, reg.name, mine);
    }
    for (let i = 0; i < mine.length; i++) {
      const { data: blob } = await supabase.storage.from(CASH_BUCKET).download(mine[i].path);
      if (blob) files[attName(l, mine[i], i)] = new Uint8Array(await blob.arrayBuffer());
      else missing.push(attName(l, mine[i], i));
    }
  }
  if (missing.length) files["fichiers-introuvables.txt"] = strToU8(missing.join("\r\n"));
  const zip = zipSync(files, { level: 0 });
  return new NextResponse(Buffer.from(zip), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="caisse-pieces_${from}_${to}.zip"`, "Cache-Control": "private, no-store" },
  });
}
