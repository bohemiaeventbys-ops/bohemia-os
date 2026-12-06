import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Res = { ok: boolean; status?: string; error?: string };
const j = (r: Res, status = 200) => NextResponse.json(r, { status, headers: { "Cache-Control": "no-store" } });
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const when = (v: unknown) => { const d = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(d) ? new Date(d).toISOString() : null; };

/**
 * Reçoit UNE action faite sur le terrain (même hors connexion) : scan, pointage sur place, case de checklist, photo.
 * L'identifiant du téléphone (uid) rend chaque envoi unique : un renvoi répond « déjà reçu », sans doublon.
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return j({ ok: false, error: "Reconnectez-vous" }, 401);
  let fd: FormData;
  try { fd = await req.formData(); } catch { return j({ ok: false, error: "Envoi illisible" }, 400); }
  let op: { uid?: string; type?: string; event_id?: string; payload?: Record<string, unknown>; employee_id?: string };
  try { op = JSON.parse(String(fd.get("op") ?? "{}")); } catch { return j({ ok: false, error: "Envoi illisible" }, 400); }
  const { uid = "", type = "", event_id = "", payload = {} } = op;
  if (!UUID.test(uid) || !UUID.test(event_id)) return j({ ok: false, error: "Action invalide" }, 400);
  // Fait par une autre personne sur ce téléphone : on n'envoie pas à son nom
  if (op.employee_id && op.employee_id !== s.employee.id) return j({ ok: false, status: "autre", error: "Cette action a été faite par une autre personne : elle doit se reconnecter pour l'envoyer." });

  const supabase = await createClient();
  const { data: allowed } = await supabase.rpc("can_field", { p_event: event_id });
  if (!allowed) return j({ ok: false, status: "refuse", error: "Vous n'êtes plus affecté(e) à cet événement." }, 403);

  const fail = (e: { message: string }) => j({ ok: false, error: e.message.replace(/^.*?: /, "") }, /Permission|affecté|invalide|Réservé/.test(e.message) ? 422 : 500);
  let res: Res;
  switch (type) {
    case "scan": {
      const mode = str(payload.mode, 20);
      const { data, error } = await supabase.rpc("scan_record", {
        p_event: event_id, p_code: str(payload.code, 60), p_mode: mode, p_qty: Number(payload.qty) || 1,
        p_condition: payload.condition === "abime" ? "abime" : "bon", p_note: str(payload.note, 1000) || null, p_photo: null,
        p_client_uid: uid, p_scanned_at: when(payload.at),
      });
      if (error) return fail(error);
      res = data as Res;
      break;
    }
    case "punch": {
      const { data, error } = await supabase.rpc("field_punch", {
        p_event: event_id, p_kind: str(payload.kind, 10), p_at: when(payload.at) ?? new Date().toISOString(), p_client_uid: uid,
        p_lat: typeof payload.lat === "number" ? payload.lat : null, p_lng: typeof payload.lng === "number" ? payload.lng : null,
      });
      if (error) return fail(error);
      res = data as Res;
      break;
    }
    case "check": {
      const item = str(payload.item_id, 40);
      if (!UUID.test(item)) return j({ ok: false, error: "Case inconnue" }, 400);
      const { data, error } = await supabase.rpc("checklist_set", { p_item: item, p_done: payload.done === true, p_base: when(payload.base), p_force: payload.force === true });
      if (error) return fail(error);
      res = data as Res;
      break;
    }
    case "photo": {
      const kind = payload.kind === "preuve_livraison" ? "preuve_livraison" : payload.kind === "probleme" ? "probleme" : "photo_installation";
      const { data: dup } = await supabase.from("field_docs").select("id").eq("client_uid", uid).maybeSingle();
      if (dup) return j({ ok: true, status: "deja_recu" });
      const file = fd.get("file");
      if (!(file instanceof File) || !file.size) return j({ ok: false, error: "Photo manquante" }, 400);
      if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) return j({ ok: false, error: "Photo trop lourde ou invalide" }, 400);
      const path = `events/${event_id}/${uid}.jpg`;
      const up = await supabase.storage.from("field-docs").upload(path, file, { contentType: file.type });
      if (up.error && !/exist|duplicate/i.test(up.error.message)) return j({ ok: false, error: "Envoi de la photo impossible" }, 500);
      const { error } = await supabase.from("field_docs").insert({ event_id, kind, file_path: path, note: str(payload.note, 1000) || null, client_uid: uid });
      if (error && error.code !== "23505") return j({ ok: false, error: "Enregistrement impossible" }, 500);
      res = { ok: true, status: error ? "deja_recu" : "ok" };
      break;
    }
    default:
      return j({ ok: false, error: "Action inconnue" }, 400);
  }
  revalidatePath(`/evenements/${event_id}`);
  revalidatePath("/terrain");
  return j(res);
}
