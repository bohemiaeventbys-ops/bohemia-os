import { createClient } from "@/lib/supabase/server";
import { collabPdf } from "@/lib/pdf/collab";
import { pdfResponse } from "@/lib/pdf/writer";
import { pdfGuard } from "@/lib/pdf/route-auth";

export const dynamic = "force-dynamic";

/** Contrat de collaboration PDF : propriétaire et commerciale seulement (vérifié ici et par la base). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Introuvable", { status: 404 });
  const g = await pdfGuard(["finance.view", "quotes.make"]);
  if ("error" in g) return g.error;
  const out = await collabPdf(await createClient(), id);
  if (!out) return new Response("Introuvable : enregistrez d'abord la collaboration.", { status: 404 });
  return pdfResponse(out.bytes, out.name);
}
