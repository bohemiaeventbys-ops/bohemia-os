import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LOCALE, TZ, formatDate } from "@/lib/dates";
import { CLIENT_DOCS_BUCKET, type Client, type Company, type Contract, type Quote, type QuoteLine } from "@/lib/clients";
import type { EventRow } from "@/lib/types";
import { loadEventActivities, usesQty } from "@/lib/activities";
import { loadEventExtras } from "@/lib/extras";
import { loadFormulaPacks } from "@/lib/formulas";
import { signedUrls } from "@/lib/storage";
import { CONTRACT_BOXES, type BoxKey } from "@/app/(app)/contrats/boxes";

const dh = (n: number) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(n)} DH`;
const day = (ts: string) => new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(ts));
const hm = (ts: string) => new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(ts)).replace(":", "h");

/** Tout ce qu'il faut pour afficher ou imprimer un contrat (page et PDF). Les droits sont ceux de la RLS. */
export async function loadContractDoc(supabase: SupabaseClient, id: string) {
  const { data: c } = await supabase.from("contracts").select("*").eq("id", id).maybeSingle<Contract>();
  if (!c) return null;
  const evId = c.event_id;
  const [{ data: company }, { data: client }, { data: event }, { data: quote }, { data: proofs }] = await Promise.all([
    supabase.from("company_settings").select("*").single<Company>(),
    c.client_id ? supabase.from("clients").select("*").eq("id", c.client_id).maybeSingle<Client>() : Promise.resolve({ data: null }),
    evId ? supabase.from("events").select("*").eq("id", evId).maybeSingle<EventRow>() : Promise.resolve({ data: null }),
    c.quote_id ? supabase.from("quotes").select("*").eq("id", c.quote_id).maybeSingle<Quote>() : Promise.resolve({ data: null }),
    evId ? supabase.from("design_proofs").select("id, decided_at, created_at").eq("event_id", evId).eq("status", "valide") : Promise.resolve({ data: [] }),
  ]);
  const ev = event as EventRow | null;
  const q = quote as Quote | null;
  const [acts, extras, { data: ql }, packs] = await Promise.all([
    evId ? loadEventActivities(supabase, evId) : Promise.resolve([] as Awaited<ReturnType<typeof loadEventActivities>>),
    evId ? loadEventExtras(supabase, evId, false) : Promise.resolve([] as Awaited<ReturnType<typeof loadEventExtras>>),
    c.quote_id ? supabase.from("quote_lines").select("*").eq("quote_id", c.quote_id).order("sort_order") : Promise.resolve({ data: [] }),
    ev?.formula_id ? loadFormulaPacks(supabase) : Promise.resolve([]),
  ]);
  const urls = await signedUrls(supabase, CLIENT_DOCS_BUCKET, [c.signed_file_path]);
  const signed = c.signed_file_path ? urls.get(c.signed_file_path) : undefined;

  // ----- Cases remplies à partir de l'événement (sans aucun prix) -----
  const formula = ev?.formula_id ? packs.find((p) => p.id === ev.formula_id) : undefined;
  const known = new Set([...acts.map((x) => x.a.name.toLowerCase()), ...extras.map((x) => x.label.toLowerCase())]);
  const others = ((ql ?? []) as QuoteLine[]).filter((l) => !known.has(l.label.toLowerCase()) && !acts.some((x) => l.label.toLowerCase().startsWith(x.a.name.toLowerCase())));
  const actLine = (x: (typeof acts)[number], unit: string) => `${x.a.name}${usesQty(x.a) ? ` pour ${x.qty} ${unit}` : ""}`;
  const prestations = [
    formula ? `Formule ${formula.name}${ev?.kids ? ` pour ${ev.kids} enfants` : ""}${formula.included.length ? ` (${formula.included.map((s) => `${s.section} : ${s.items.join(", ")}`).join(" ; ")})` : ""}` : null,
    ...others.map((l) => `${Number(l.qty) > 1 ? `${Number(l.qty)} × ` : ""}${l.label}${l.details ? ` (${l.details})` : ""}`),
    ...acts.filter((x) => x.a.category === "atelier").map((x) => `Atelier ${actLine(x, "enfants")}`),
    ...acts.filter((x) => x.a.category === "gonflable").map((x) => x.a.name),
    ...extras.map((x) => `${x.qty !== 1 ? `${x.qty} × ` : ""}${x.label}${x.note ? ` (${x.note})` : ""}`),
    ev?.extras_notes?.trim() || null,
  ].filter(Boolean).join("\n");
  const anims = acts.filter((x) => x.a.category === "animation").map((x) => x.a.name).join(" + ");
  const total = c.total_mad != null ? Number(c.total_mad) : null;
  const deposit = c.deposit_mad != null ? Number(c.deposit_mad) : null;
  const validated = (proofs ?? []) as { decided_at: string | null; created_at: string }[];
  const auto: Record<BoxKey, string> = {
    societe: [company?.legal_name ?? "Bohemia Events", company?.address?.replace(/\n/g, ", "), [company?.ice && `ICE ${company.ice}`, company?.rc && `RC ${company.rc}`].filter(Boolean).join(" / "), company?.phone].filter(Boolean).join(" · "),
    client: [client?.name ?? ev?.client_name, client?.phone ?? ev?.client_phone, client?.email].filter(Boolean).join(" · "),
    evenement: [ev?.name, ev?.kids ? `${ev.kids} enfants` : null].filter(Boolean).join(" · "),
    date: ev ? formatDate(ev.event_date) : "",
    adresse: ev?.address ?? "",
    theme: "",
    devis: [q ? `Devis ${q.number} du ${formatDate(q.issue_date)}` : null, validated.length ? `Visuel validé le ${formatDate((validated[0].decided_at ?? validated[0].created_at).slice(0, 10))}` : null].filter(Boolean).join(" · "),
    prestations,
    stands: acts.filter((x) => x.a.category === "stand").map((x) => actLine(x, "personnes")).join("\n"),
    livraison: ev?.setup_at ? `${day(ev.setup_at)} à partir de ${hm(ev.setup_at)}${ev.start_at ? `, décor prêt avant ${hm(ev.start_at)}` : ""}` : "",
    animation: [ev?.start_at ? `De ${hm(ev.start_at)}${ev.end_at ? ` à ${hm(ev.end_at)}` : ""}` : null, anims || null].filter(Boolean).join(" · "),
    reprise: ev?.teardown_at ? `${day(ev.teardown_at)} à ${hm(ev.teardown_at)}` : "",
    total: total != null ? [`Total TTC : ${dh(total)}`, deposit != null ? `Acompte : ${dh(deposit)}` : `Acompte 50 % : ${dh(total / 2)}`, `Solde : ${dh(Math.max(total - (deposit ?? total / 2), 0))}`].join(" · ") : "",
    fait: `Casablanca, le ${formatDate(c.created_at.slice(0, 10))}`,
  };
  const fields = (c.fields ?? {}) as Partial<Record<BoxKey, string>>;
  const val = (k: BoxKey) => (fields[k] ?? auto[k]);
  const edited = Object.keys(fields).length > 0;
  const paras = c.body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return { c, company, client: client as Client | null, ev, q, auto, fields, val, edited, paras, signed, total, deposit };
}
export { CONTRACT_BOXES };
