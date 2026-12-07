import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Photos (chaque envoi a son propre nom de fichier, jamais remplacé) : leur lien peut être réutilisé. */
const PHOTO_BUCKETS = new Set(["stock-photos", "avatars", "design-proofs", "figurines", "field-docs"]);
const PHOTO_TTL = 24 * 3600; // lien valable 24 h…
const PHOTO_REUSE = 12 * 3600; // …réutilisé tant qu'il lui reste au moins 12 h
/** Liens déjà signés, gardés en mémoire du serveur : même lien d'une page à l'autre,
 *  donc le navigateur (ordi, téléphone) garde la photo au lieu de la retélécharger à chaque fois. */
const memo = new Map<string, { url: string; until: number }>();

/** URLs signées (1 h) pour des fichiers privés du stockage.
 *  Un chemin qui commence par « /catalogue/ » est une image fixe du site (public/catalogue/) : renvoyée telle quelle. */
export async function signedUrls(supabase: SupabaseClient, bucket: string, paths: (string | null | undefined)[], seconds = 3600) {
  const out = new Map<string, string>();
  const all = Array.from(new Set(paths.filter((p): p is string => !!p)));
  for (const p of all) if (p.startsWith("/catalogue/")) out.set(p, p);
  let list = all.filter((p) => !p.startsWith("/catalogue/"));
  const reuse = PHOTO_BUCKETS.has(bucket) && seconds <= PHOTO_TTL;
  const now = Date.now();
  if (reuse) {
    list = list.filter((p) => {
      const m = memo.get(`${bucket}/${p}`);
      if (m && m.until - now > PHOTO_REUSE * 1000) {
        out.set(p, m.url);
        return false;
      }
      return true;
    });
  }
  if (!list.length) return out;
  const ttl = reuse ? PHOTO_TTL : seconds;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(list, ttl);
  for (const d of data ?? []) {
    if (!d.signedUrl || !d.path) continue;
    out.set(d.path, d.signedUrl);
    if (reuse) memo.set(`${bucket}/${d.path}`, { url: d.signedUrl, until: now + ttl * 1000 });
  }
  if (memo.size > 20000) for (const [k, v] of memo) if (v.until - now < PHOTO_REUSE * 1000) memo.delete(k);
  return out;
}
