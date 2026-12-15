import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventRow } from "./types";
import type { Tone } from "./labels";
import { designGroups, type Proof } from "./design";

/** Activité : Bohemia Events (mariages, corporate…) ou Bohemia Birthdays (anniversaires). */
export const ACTIVITY: Record<"events" | "birthdays" | "collab", { label: string; ar: string; short: string }> = {
  events: { label: "Bohemia Events", ar: "Bohemia Events", short: "Events" },
  birthdays: { label: "Bohemia Birthdays", ar: "Bohemia Birthdays", short: "Birthdays" },
  collab: { label: "Collaboration", ar: "تعاون", short: "Collab" },
};
export const activityOf = (e: Pick<EventRow, "activity" | "event_type">) => e.activity ?? (e.event_type === "anniversaire" ? "birthdays" : "events");

/** Trois grandes étapes du dossier, lisibles par tous. */
export function phaseOf(status: EventRow["status"]): { key: "demande" | "option" | "confirme" | "termine" | "annule"; label: string; tone: Tone } {
  if (status === "annule") return { key: "annule", label: "Annulé", tone: "clay" };
  if (status === "prospect" || status === "devis_envoye") return { key: "demande", label: "Demande", tone: "sand" };
  if (status === "option") return { key: "option", label: "Option", tone: "plum" };
  if (status === "realise" || status === "cloture") return { key: "termine", label: "Terminé", tone: "neutral" };
  return { key: "confirme", label: "Confirmé", tone: "sage" };
}

export type FlowState = { label: string; tone: Tone };
export type Missing = { key: string; label: string; href: string; finance?: boolean };
export type EventFlow = {
  design: FlowState;
  material: FlowState;
  payment: FlowState | null; // null = pas le droit de voir les montants
  missing: Missing[];
  next: Missing | null;
  money?: { quoted: number; paid: number; due: number; hasQuote: boolean };
};

type Line = { event_id: string; status: string; qty: number };
type Assign = { event_id: string; role: string };
type QuoteRow = { event_id: string; status: string; total_mad: number };
type PayRow = { event_id: string; amount_mad: number };

/** Charge en une fois ce qu'il faut pour afficher les statuts et « ce qui manque » d'une liste d'événements. */
/** fin : montants et règlement (direction + commerciale) ; quotesAccess : savoir s'il existe un devis (sans montants). */
export async function loadFlows(supabase: SupabaseClient, events: EventRow[], fin: boolean, quotesAccess = fin): Promise<Map<string, EventFlow>> {
  const ids = events.map((e) => e.id);
  const out = new Map<string, EventFlow>();
  if (!ids.length) return out;
  const none = Promise.resolve({ data: [] as unknown[] });
  const [{ data: proofs }, { data: lines }, { data: assigns }, { data: quotes }, { data: pays }] = await Promise.all([
    supabase.from("design_proofs").select("id, event_id, title, status, graphic_ok_at, created_at, file_path, version").in("event_id", ids).neq("status", "annule"),
    supabase.from("event_items").select("event_id, status, qty").in("event_id", ids),
    supabase.from("event_assignments").select("event_id, role").in("event_id", ids),
    fin || quotesAccess ? supabase.from("quotes").select(fin ? "event_id, status, total_mad" : "event_id, status").in("event_id", ids).neq("status", "annule") : none,
    fin ? supabase.from("payments").select("event_id, amount_mad").in("event_id", ids) : none,
  ]);
  const by = <T extends { event_id: string }>(rows: unknown[] | null) => {
    const m = new Map<string, T[]>();
    for (const r of (rows ?? []) as T[]) m.set(r.event_id, [...(m.get(r.event_id) ?? []), r]);
    return m;
  };
  const P = by<Proof & { event_id: string }>(proofs), Li = by<Line>(lines), A = by<Assign>(assigns), Q = by<QuoteRow>(quotes), Pa = by<PayRow>(pays);
  for (const e of events) out.set(e.id, computeFlow(e, { proofs: P.get(e.id) ?? [], lines: Li.get(e.id) ?? [], assigns: A.get(e.id) ?? [], quotes: fin || quotesAccess ? Q.get(e.id) ?? [] : null, pays: Pa.get(e.id) ?? [] }, fin));
  return out;
}

export function computeFlow(e: EventRow, d: { proofs: Proof[]; lines: Line[]; assigns: Assign[]; quotes: QuoteRow[] | null; pays: PayRow[] }, fin = true): EventFlow {
  const id = e.id;
  const g = designGroups(d.proofs)[0];
  const design: FlowState = !g?.main ? { label: "Pas de design", tone: "neutral" }
    : g.fullyApproved && !g.pending ? { label: "Design validé", tone: "sage" }
    : g.fullyApproved && g.pending ? { label: "Nouvelle version à valider", tone: "ochre" }
    : { label: "Design à valider", tone: "ochre" };

  const qty = (st: string[]) => d.lines.filter((l) => st.includes(l.status)).length;
  const n = d.lines.length;
  const material: FlowState = !n ? { label: "Rien réservé", tone: "neutral" }
    : qty(["retourne"]) === n ? { label: "Matériel rentré", tone: "sage" }
    : qty(["charge", "retourne"]) === n ? { label: "Matériel chargé", tone: "teal" }
    : qty(["prepare", "charge", "retourne"]) === n ? { label: "Matériel préparé", tone: "teal" }
    : qty(["prepare", "charge"]) > 0 ? { label: "Préparation en cours", tone: "ochre" }
    : { label: "Matériel réservé", tone: "mist" };

  let payment: FlowState | null = null;
  let money: EventFlow["money"];
  if (d.quotes && fin) {
    const accepted = d.quotes.filter((q) => q.status === "accepte");
    const quoted = (accepted.length ? accepted : []).reduce((a, q) => a + Number(q.total_mad), 0);
    const paid = d.pays.reduce((a, p) => a + Number(p.amount_mad), 0);
    money = { quoted, paid, due: Math.max(0, quoted - paid), hasQuote: d.quotes.length > 0 };
    payment = !d.quotes.length ? { label: "Pas de devis", tone: "neutral" }
      : !accepted.length ? { label: "Devis en attente", tone: "ochre" }
      : paid <= 0 ? { label: "Acompte à recevoir", tone: "clay" }
      : paid + 0.5 < quoted ? { label: "Solde à recevoir", tone: "ochre" }
      : { label: "Réglé", tone: "sage" };
  }

  const missing: Missing[] = [];
  const edit = `/evenements/${id}/modifier`;
  const phase = phaseOf(e.status).key;
  if (!e.event_date) missing.push({ key: "date", label: "Ajouter la date", href: edit });
  if (!e.client_id && !e.client_name) missing.push({ key: "client", label: "Choisir le client", href: edit });
  if (!e.address && !e.city) missing.push({ key: "lieu", label: "Indiquer le lieu", href: edit });
  if (!e.manager_id) missing.push({ key: "responsable", label: "Désigner le responsable", href: edit });
  if (activityOf(e) === "birthdays" && e.event_type === "anniversaire" && !e.theme) missing.push({ key: "theme", label: "Choisir le thème", href: edit });
  if (activityOf(e) === "birthdays" ? !e.kids && !e.guests : !e.guests) missing.push({ key: "personnes", label: activityOf(e) === "birthdays" ? "Indiquer le nombre d'enfants" : "Indiquer le nombre de personnes", href: edit });
  if (d.quotes && !d.quotes.length) missing.push({ key: "devis", label: "Préparer le devis", href: `/devis/nouveau?evenement=${id}&client=${e.client_id ?? ""}`, finance: true });
  if (phase !== "demande") {
    if (!e.start_at) missing.push({ key: "horaires", label: "Renseigner les horaires", href: edit });
    if (design.label !== "Design validé") missing.push({ key: "design", label: g?.main ? "Obtenir la validation du design" : "Ajouter le design", href: `/evenements/${id}?section=design#design` });
    if (!n && e.event_date) missing.push({ key: "materiel", label: "Réserver le matériel", href: `/evenements/${id}/materiel/choisir` });
    if (!d.assigns.length) missing.push({ key: "equipe", label: "Affecter l'équipe", href: `/evenements/${id}?section=equipe#equipe` });
    if (money && money.hasQuote && money.paid <= 0 && payment?.label !== "Devis en attente") missing.push({ key: "acompte", label: "Encaisser l'acompte", href: `/evenements/${id}?section=paiements#paiements`, finance: true });
  } else if (d.quotes?.some((q) => q.status === "accepte") || e.status === "devis_envoye") {
    missing.push({ key: "confirmer", label: "Confirmer l'événement", href: edit });
  }
  return { design, material, payment, missing, next: missing[0] ?? null, money };
}
