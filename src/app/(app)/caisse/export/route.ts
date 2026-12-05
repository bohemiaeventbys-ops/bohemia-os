import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isValidISODate, startOfMonth, todayISO } from "@/lib/dates";
import { loadRegisters, pickRegister } from "@/lib/caisse-server";
import { journalCsv, loadPeriod } from "@/lib/caisse-export";

/** Export du journal (Excel / CSV) : solde d'ouverture, mouvements, justificatifs, solde de clôture. Direction seule. */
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
  return new NextResponse(journalCsv(data, from, to), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="journal-caisse_${from}_${to}.csv"`, "Cache-Control": "private, no-store" },
  });
}
