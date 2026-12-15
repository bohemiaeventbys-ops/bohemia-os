import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Trace une action sensible (PDF, export, envoi) dans le journal. Ne bloque jamais l'action. */
export async function logSensitive(kind: string, record?: string | null, summary?: string | null) {
  try {
    const supabase = await createClient();
    await supabase.rpc("log_action", { p_kind: kind, p_record: record ?? null, p_summary: summary ?? null });
  } catch {
    /* journal indisponible : on n'empêche pas le travail */
  }
}
