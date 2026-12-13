/** Montant en toutes lettres (français), pour « Arrêtée la présente facture à la somme de … ». */
const U = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const D = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];

function under100(n: number, plural = true): string {
  if (n < 20) return U[n];
  const d = Math.floor(n / 10), u = n % 10;
  if (d === 7 || d === 9) return D[d] + (d === 7 && u === 1 ? " et " : "-") + U[10 + u];
  if (u === 0) return d === 8 ? (plural ? "quatre-vingts" : "quatre-vingt") : D[d];
  return D[d] + (u === 1 && d !== 8 ? " et un" : "-" + U[u]);
}
function under1000(n: number, plural = true): string {
  const c = Math.floor(n / 100), r = n % 100;
  const head = c === 0 ? "" : c === 1 ? "cent" : U[c] + " cent" + (r === 0 && plural ? "s" : "");
  const tail = r === 0 ? "" : under100(r, plural);
  return [head, tail].filter(Boolean).join(" ");
}
export function enLettres(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "zéro";
  const parts: string[] = [];
  const mds = Math.floor(n / 1e9), mns = Math.floor((n % 1e9) / 1e6), ks = Math.floor((n % 1e6) / 1000), r = n % 1000;
  if (mds) parts.push(under1000(mds) + " milliard" + (mds > 1 ? "s" : ""));
  if (mns) parts.push(under1000(mns) + " million" + (mns > 1 ? "s" : ""));
  if (ks) parts.push(ks === 1 ? "mille" : under1000(ks, false) + " mille");
  if (r) parts.push(under1000(r));
  return parts.join(" ");
}
/** Ex. 16200 → « Seize mille deux cents dirhams » ; 10,50 → « Dix dirhams et cinquante centimes » */
export function montantEnLettres(v: number): string {
  const cents = Math.round(Math.abs(v) * 100);
  const dh = Math.floor(cents / 100), c = cents % 100;
  const s = `${enLettres(dh)} dirham${dh > 1 ? "s" : ""}` + (c ? ` et ${enLettres(c)} centime${c > 1 ? "s" : ""}` : "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
