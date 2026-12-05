import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CashRegister } from "./caisse";

/** Caisses visibles par la personne connectée (la base filtre : les siennes, ou toutes pour la direction). */
export async function loadRegisters(supabase: SupabaseClient): Promise<CashRegister[]> {
  const { data } = await supabase.from("cash_registers").select("*").eq("is_active", true).order("name");
  return (data ?? []).map((r) => ({ ...r, opening_balance: Number(r.opening_balance) })) as CashRegister[];
}

export function pickRegister(list: CashRegister[], wanted?: string | null) {
  return list.find((r) => r.id === wanted) ?? list[0] ?? null;
}

/** Fichiers envoyés depuis le navigateur : [{path, name, mime, kind}] */
export function readFiles(raw: FormDataEntryValue | null, registerId: string) {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const arr = JSON.parse(raw) as { path?: unknown; name?: unknown; mime?: unknown; kind?: unknown }[];
    return arr
      .filter((f) => typeof f.path === "string" && f.path.startsWith(`${registerId}/`) && !f.path.includes(".."))
      .map((f) => ({ path: String(f.path), name: typeof f.name === "string" ? f.name.slice(0, 200) : null, mime: typeof f.mime === "string" ? f.mime : null, kind: typeof f.kind === "string" ? f.kind : "ticket" }));
  } catch {
    return [];
  }
}
