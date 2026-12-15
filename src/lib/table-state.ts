/** Lit la recherche et les filtres d'une adresse (?q=…&f_fournisseur=…) : la page serveur les passe à DataTable en `initial`. */
export function tableStateFromParams(sp: Record<string, string | string[] | undefined>) {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const filters: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (k.startsWith("f_") && one(v)) filters[k.slice(2)] = one(v);
  return { q: one(sp.q), filters };
}
