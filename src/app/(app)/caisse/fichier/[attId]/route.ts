import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { CASH_BUCKET } from "@/lib/caisse";

/** Ouvre (ou télécharge) une pièce jointe de la caisse : lien signé de 5 minutes, droits vérifiés par la base. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ attId: string }> }) {
  const { attId } = await params;
  const supabase = await createClient();
  const { data: a } = await supabase.from("cash_attachments").select("path, file_name").eq("id", attId).maybeSingle();
  if (!a) return new NextResponse("Pièce introuvable ou accès refusé.", { status: 404 });
  const download = req.nextUrl.searchParams.has("telecharger") ? (a.file_name ?? a.path.split("/").pop() ?? "piece") : undefined;
  const { data } = await supabase.storage.from(CASH_BUCKET).createSignedUrl(a.path, 300, download ? { download } : undefined);
  if (!data?.signedUrl) return new NextResponse("Fichier indisponible.", { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
