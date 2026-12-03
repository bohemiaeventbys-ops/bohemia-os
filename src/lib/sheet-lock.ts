import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type SheetState = "ouverte" | "verrouillee" | "chargee";
export interface SheetLock { state: SheetState; lockAt: string | null; canApprove: boolean }

/** État de la fiche matériel : ouverte, bloquée (après la veille à 18 h) ou chargée. Ouverte si la mise à jour n'est pas installée. */
export async function loadSheetLock(supabase: SupabaseClient, eventId: string): Promise<SheetLock> {
  const [st, at, ap] = await Promise.all([
    supabase.rpc("event_sheet_state", { p_event: eventId }),
    supabase.rpc("event_lock_at", { p_event: eventId }),
    supabase.rpc("sheet_can_approve"),
  ]);
  return { state: ((st.data as SheetState | null) ?? "ouverte"), lockAt: (at.data as string | null) ?? null, canApprove: !!ap.data };
}
