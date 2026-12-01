import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** URLs signées (1 h) pour des fichiers privés du stockage.
 *  Un chemin qui commence par « /catalogue/ » est une image fixe du site (public/catalogue/) : renvoyée telle quelle. */
export async function signedUrls(supabase: SupabaseClient, bucket: string, paths: (string | null | undefined)[], seconds = 3600) {
  const out = new Map<string, string>();
  const all = Array.from(new Set(paths.filter((p): p is string => !!p)));
  for (const p of all) if (p.startsWith("/catalogue/")) out.set(p, p);
  const list = all.filter((p) => !p.startsWith("/catalogue/"));
  if (!list.length) return out;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(list, seconds);
  for (const d of data ?? []) if (d.signedUrl && d.path) out.set(d.path, d.signedUrl);
  return out;
}
