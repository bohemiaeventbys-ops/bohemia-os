import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { AttachmentKind, CashLine } from "@/lib/caisse";
import { cashPdf, pdfFileName } from "@/lib/caisse-pdf";

/** Reçu (entrée client) ou bon de sortie numéroté, en PDF. Droits vérifiés par la base. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: m } = await supabase.from("cash_movements").select("register_id, op_date, status").eq("id", id).maybeSingle();
  if (!m) return new NextResponse("Mouvement introuvable ou accès refusé.", { status: 404 });
  const [{ data: rows }, { data: reg }, { data: company }, { data: atts }] = await Promise.all([
    supabase.rpc("cash_journal", { p_register: m.register_id, p_from: m.op_date, p_to: m.op_date }),
    supabase.from("cash_registers").select("name, company_name").eq("id", m.register_id).single(),
    supabase.from("company_settings").select("*").maybeSingle(),
    supabase.from("cash_attachments").select("kind, file_name").eq("movement_id", id),
  ]);
  const l = ((rows ?? []) as CashLine[]).find((x) => x.id === id);
  if (!l || !l.doc_number) return new NextResponse("Le document est disponible une fois le mouvement enregistré définitivement.", { status: 404 });
  const bytes = await cashPdf({ ...l, amount: Number(l.amount) }, company ? { ...company, company_name: reg?.company_name } : { company_name: reg?.company_name }, reg?.name ?? "Caisse",
    (atts ?? []) as { kind: AttachmentKind; file_name: string | null }[]);
  return new NextResponse(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${pdfFileName(l)}"`, "Cache-Control": "private, no-store" },
  });
}
