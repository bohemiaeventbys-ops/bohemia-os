import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PrintSupplier } from "@/app/(app)/evenements/[id]/impression/print-editor";

/** Fournisseurs proposés pour une commande d'impression (les imprimeries d'abord, dans l'éditeur). */
export async function loadPrintSuppliers(supabase: SupabaseClient): Promise<PrintSupplier[]> {
  const { data } = await supabase.from("suppliers").select("id, name, categories").eq("is_active", true).order("name");
  return ((data ?? []) as PrintSupplier[]).map((x) => ({ ...x, categories: x.categories ?? [] }));
}
