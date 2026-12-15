import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ficheTechniquePdf } from "@/lib/pdf/fiche-technique";
import { pdfResponse } from "@/lib/pdf/writer";

export const dynamic = "force-dynamic";

/** Fiche technique PDF (sans prix) : direction, dépôt, ou personne affectée à cet événement. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Introuvable", { status: 404 });
  const s = await getSession();
  if (!s) return new Response("Connexion requise", { status: 401 });
  const supabase = await createClient();
  const wide = s.can("events.manage") || s.can("stock.move") || s.can("stock.manage");
  if (!wide) {
    const [{ data: a }, { data: b }] = await Promise.all([
      supabase.from("event_team").select("event_id").eq("event_id", id).eq("employee_id", s.employee.id).limit(1),
      supabase.from("event_assignments").select("event_id").eq("event_id", id).eq("employee_id", s.employee.id).limit(1),
    ]);
    if (!a?.length && !b?.length) return new Response("Accès refusé : vous n'êtes pas affecté(e) à cet événement.", { status: 403 });
  }
  const out = await ficheTechniquePdf(supabase, id);
  if (!out) return new Response("Introuvable ou date à renseigner", { status: 404 });
  return pdfResponse(out.bytes, out.name);
}
