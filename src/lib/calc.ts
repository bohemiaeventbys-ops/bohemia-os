import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { vatOf } from "./suppliers";

/**
 * Calcul automatique d'un événement, à partir des documents déjà saisis (rien à retaper) :
 * - vendu : devis acceptés (le 1er = devis, les suivants = suppléments). Sans devis accepté : factures émises.
 * - coûts : dépenses rattachées à l'événement (prestataires, achats, charges). Une commande fournisseur
 *   n'a qu'une seule dépense (même si elle est facturée ensuite) : pas de double comptage.
 * - prestataires choisis avec leurs articles : prix de vente et coût figés au choix. Le coût prévu compte
 *   tant qu'aucune facture du prestataire n'est saisie ; sans devis ni facture, leur prix de vente fait le vendu.
 * - impression : prix convenu des commandes, tant que la facture de l'imprimerie n'est pas saisie.
 * - encaissé : paiements réellement enregistrés.
 * La marge se calcule en HT des deux côtés (ventes HT − coûts HT).
 */
export type EventCalc = {
  soldHT: number; soldVAT: number; soldTTC: number; source: "devis" | "factures" | "prestataires" | "aucun";
  supplierSale: number; supplierCost: number;
  lines: { label: string; ht: number; ttc: number }[];
  costHT: number; costTTC: number; costs: { label: string; ttc: number; ht: number; paid: number }[];
  received: number; remaining: number; margin: number; marginPct: number | null;
  showTTC: boolean; clientKind: string | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function eventCalc(supabase: SupabaseClient, eventId: string, clientId: string | null): Promise<EventCalc> {
  const [{ data: quotes }, { data: invoices }, { data: expenses }, { data: pays }, { data: client }, { data: co }] = await Promise.all([
    supabase.from("quotes").select("number, title, subtotal_mad, vat_mad, total_mad, status, decided_at, created_at").eq("event_id", eventId).eq("status", "accepte").order("created_at"),
    supabase.from("invoices").select("id, number, subtotal_mad, vat_mad, total_mad, status").eq("event_id", eventId).neq("status", "annulee"),
    supabase.from("expenses").select("label, amount_mad, paid_mad, vat_rate, service_id, supplier_id").eq("event_id", eventId),
    supabase.from("payments").select("id, amount_mad").eq("event_id", eventId),
    clientId ? supabase.from("clients").select("kind").eq("id", clientId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("company_settings").select("ttc_client_kinds").limit(1).maybeSingle(),
  ]);

  let lines: EventCalc["lines"];
  let source: EventCalc["source"];
  if (quotes?.length) {
    source = "devis";
    lines = quotes.map((q, i) => ({ label: `${i === 0 ? "Devis" : "Supplément"} ${q.number}${q.title ? ` · ${q.title}` : ""}`, ht: Number(q.subtotal_mad), ttc: Number(q.total_mad) }));
  } else if (invoices?.length) {
    source = "factures";
    lines = invoices.map((f) => ({ label: `Facture ${f.number}`, ht: Number(f.subtotal_mad), ttc: Number(f.total_mad) }));
  } else {
    source = "aucun";
    lines = [];
  }

  // Prestataires choisis (articles) : prix figés, lus seulement si la table existe et si l'utilisateur a accès
  const [{ data: sl }, { data: sp }, { data: svcs }] = await Promise.all([
    supabase.from("event_service_lines").select("id, service_id, qty").eq("event_id", eventId),
    supabase.from("event_service_line_prices").select("line_id, unit_cost, unit_price").eq("event_id", eventId),
    supabase.from("event_services").select("id, status, suppliers(name)").eq("event_id", eventId),
  ]);
  const pr = new Map((sp ?? []).map((p) => [p.line_id as string, p]));
  const svcName = new Map((svcs ?? []).filter((v) => v.status !== "annule").map((v) => [v.id as string, ((v.suppliers as unknown as { name: string } | null)?.name ?? "Prestataire")]));
  const bySvc = new Map<string, { sale: number; cost: number }>();
  for (const l of sl ?? []) {
    if (!svcName.has(l.service_id as string)) continue;
    const p = pr.get(l.id as string);
    const t = bySvc.get(l.service_id as string) ?? { sale: 0, cost: 0 };
    t.sale += Number(p?.unit_price ?? 0) * Number(l.qty);
    t.cost += Number(p?.unit_cost ?? 0) * Number(l.qty);
    bySvc.set(l.service_id as string, t);
  }
  const supplierSale = r2([...bySvc.values()].reduce((a, t) => a + t.sale, 0));
  const supplierCost = r2([...bySvc.values()].reduce((a, t) => a + t.cost, 0));
  if (source === "aucun" && supplierSale > 0) {
    source = "prestataires";
    lines = [...bySvc.entries()].filter(([, t]) => t.sale > 0).map(([id, t]) => ({ label: `${svcName.get(id)} (prix de vente)`, ht: r2(t.sale), ttc: r2(t.sale) }));
  }
  const billed = new Set((expenses ?? []).map((x) => x.service_id as string | null).filter(Boolean));

  const costs = (expenses ?? []).map((x) => {
    const ttc = Number(x.amount_mad);
    return { label: x.label as string, ttc, ht: r2(ttc - vatOf(ttc, Number(x.vat_rate ?? 0))), paid: Number(x.paid_mad ?? 0) };
  });
  // Commandes d'impression : prix convenu compté tant qu'aucune facture de cette imprimerie n'est saisie pour l'événement
  const [{ data: po }, { data: pp }] = await Promise.all([
    supabase.from("print_orders").select("id, number, status, supplier_id").eq("event_id", eventId),
    supabase.from("print_order_prices").select("order_id, amount_mad").eq("event_id", eventId),
  ]);
  const billedSup = new Set((expenses ?? []).map((x) => x.supplier_id as string | null).filter(Boolean));
  const poPrice = new Map((pp ?? []).map((p) => [p.order_id as string, Number(p.amount_mad ?? 0)]));
  for (const o of po ?? []) {
    const amt = poPrice.get(o.id as string) ?? 0;
    if (o.status === "annule" || amt <= 0 || (o.supplier_id && billedSup.has(o.supplier_id as string))) continue;
    costs.push({ label: `Impression ${o.number ?? ""} (prix convenu)`, ttc: r2(amt), ht: r2(amt), paid: 0 });
  }
  for (const [id, t] of bySvc) if (!billed.has(id) && t.cost > 0) costs.push({ label: `${svcName.get(id)} (coût prévu)`, ttc: r2(t.cost), ht: r2(t.cost), paid: 0 });
  const soldHT = r2(lines.reduce((a, l) => a + l.ht, 0));
  const soldTTC = r2(lines.reduce((a, l) => a + l.ttc, 0));
  const costTTC = r2(costs.reduce((a, c) => a + c.ttc, 0));
  const costHT = r2(costs.reduce((a, c) => a + c.ht, 0));

  // Paiements de l'événement, directs ou via ses factures (chaque paiement compté une seule fois)
  const invIds = (invoices ?? []).map((f) => f.id as string);
  const { data: viaInv } = invIds.length ? await supabase.from("payments").select("id, amount_mad").in("invoice_id", invIds) : { data: [] };
  const seen = new Map<string, number>();
  for (const p of [...(pays ?? []), ...(viaInv ?? [])]) seen.set(p.id as string, Number(p.amount_mad));
  const received = r2([...seen.values()].reduce((a, v) => a + v, 0));

  const kinds = (co?.ttc_client_kinds as string[] | undefined) ?? ["entreprise"];
  const clientKind = (client?.kind as string | undefined) ?? null;
  const margin = r2(soldHT - costHT);
  return {
    soldHT, soldVAT: r2(soldTTC - soldHT), soldTTC, source, supplierSale, supplierCost, lines, costHT, costTTC, costs,
    received, remaining: r2(Math.max(0, soldTTC - received)), margin, marginPct: soldHT > 0 ? Math.round((margin / soldHT) * 1000) / 10 : null,
    showTTC: clientKind ? kinds.includes(clientKind) : false, clientKind,
  };
}
