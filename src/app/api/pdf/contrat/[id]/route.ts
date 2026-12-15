import { createClient } from "@/lib/supabase/server";
import { contractPdf } from "@/lib/pdf/documents";
import { pdfResponse } from "@/lib/pdf/writer";
import { pdfGuard } from "@/lib/pdf/route-auth";
import { logSensitive } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Contrat PDF : propriétaire et commerciales habilitées seulement. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Introuvable", { status: 404 });
  const g = await pdfGuard(["finance.view", "quotes.make"]);
  if ("error" in g) return g.error;
  const supabase = await createClient();
  const out = await contractPdf(supabase, id);
  if (!out) return new Response("Introuvable", { status: 404 });
  await logSensitive("pdf_contrat", id);
  return pdfResponse(out.bytes, out.name);
}
