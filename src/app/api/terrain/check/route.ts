import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canFieldDocs, fieldEventIds } from "@/lib/server/field-scope";

export const dynamic = "force-dynamic";

/** Au retour du réseau : quels dossiers téléchargés sont encore autorisés pour cette personne ? */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Connexion requise" }, { status: 401 });
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter((v) => /^[0-9a-f-]{36}$/i.test(v)).slice(0, 200);
  const allowed = await fieldEventIds(await createClient(), s, ids);
  return NextResponse.json({ employee_id: s.employee.id, allowed, can_docs: canFieldDocs(s) }, { headers: { "Cache-Control": "no-store" } });
}
