"use server";

import { ACTIVITY_CATS, activityPrice, loadEventActivities } from "@/lib/activities";
import { loadEventExtras } from "@/lib/extras";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { fail, str, type ActionResult } from "@/lib/action";
import { addDays, formatDateTime, todayISO } from "@/lib/dates";
import { CLIENT_DOCS_BUCKET, money2, PAY_METHODS, type Company, type Quote } from "@/lib/clients";
import type { EventRow } from "@/lib/types";
import { FORMULA_CATEGORIES, formulaLine, type Formula } from "@/lib/formulas";

/** Tous les chiffres (factures, contrats, paiements) : la propriétaire seule. */
async function guard() {
  const s = await requireSession();
  if (!s.can("finance.view")) throw new Error("Réservé à la propriétaire.");
  return s;
}
/** Devis : la propriétaire, ou une personne qui a « Faire les devis ». */
async function guardQuote() {
  const s = await requireSession();
  if (!s.can("finance.view") && !s.can("quotes.make")) throw new Error("Réservé à la propriétaire et aux personnes qui font les devis.");
  return s;
}
function num(v: string | null | undefined) {
  if (v == null || v.trim() === "") return null;
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}
function refresh(...paths: (string | null | undefined)[]) {
  revalidatePath("/devis");
  for (const p of paths) if (p) revalidatePath(p);
}

export async function createQuote(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const supabase = await createClient();
  const eventId = str(fd, "event_id");
  let clientId = str(fd, "client_id");
  let title = str(fd, "title") ?? "Décoration";
  if (eventId) {
    const { data: e } = await supabase.from("events").select("*").eq("id", eventId).maybeSingle<EventRow>();
    if (e) { clientId = clientId ?? e.client_id ?? null; title = str(fd, "title") ?? e.name; }
  }
  const { data: c } = await supabase.from("company_settings").select("*").single<Company>();
  const { data, error } = await supabase.from("quotes").insert({
    event_id: eventId, client_id: clientId, title,
    vat_rate: c?.vat_rate ?? 20, deposit_pct: c?.deposit_pct ?? 50, terms: c?.quote_terms ?? null,
    valid_until: addDays(todayISO(), c?.quote_validity_days ?? 15),
  }).select("id").single();
  if (error) return fail(error);
  // Devis déjà fait ailleurs : on joint le fichier et on reprend le montant HT en une ligne.
  const file = fd.get("file");
  if (file instanceof File && file.size > 0) {
    const up = await upload(supabase, `quotes/${data.id}`, file);
    if (up.error) return { error: `Devis créé, mais le fichier n'a pas pu être joint : ${up.error}` };
    const ht = num(str(fd, "amount_ht"));
    if (ht != null && !Number.isNaN(ht) && ht > 0) {
      await supabase.from("quote_lines").insert({ quote_id: data.id, label: "Selon devis joint", qty: 1, unit_price: Math.round(ht * 100) / 100, sort_order: 0 });
    }
  } else {
    const n = await linesFromFormulas(supabase, data.id, fd);
    if (n === 0 && eventId && fd.get("prefill") === "on") await prefillFromEvent(supabase, data.id, eventId);
    else if (eventId && fd.get("prefill") === "on") await prefillFromEvent(supabase, data.id, eventId, 1000);
  }
  refresh(eventId ? `/evenements/${eventId}` : null);
  return { redirect: `/devis/${data.id}` };
}

/** Joint (ou remplace) le fichier PDF / photo d'un devis fait hors de l'application. */
/**
 * Devis pré-rempli à partir de l'événement : les prestataires (avec leur prix de vente HT déjà connu)
 * et le mobilier du dépôt (prix à saisir). Il ne reste qu'à mettre les prix de ce qu'on produit nous-mêmes.
 */
async function prefillFromEvent(supabase: Awaited<ReturnType<typeof createClient>>, quoteId: string, eventId: string, start = 0) {
  const [{ data: sl }, { data: sp }, { data: svc }, { data: items }] = await Promise.all([
    supabase.from("event_service_lines").select("id, service_id, label, qty, created_at").eq("event_id", eventId).order("created_at"),
    supabase.from("event_service_line_prices").select("line_id, unit_price").eq("event_id", eventId),
    supabase.from("event_services").select("id, description, status, suppliers(categories)").eq("event_id", eventId),
    supabase.from("event_items").select("qty, qty_short, color, finish, stock_items(name, code)").eq("event_id", eventId).order("created_at"),
  ]);
  const price = new Map((sp ?? []).map((p) => [p.line_id as string, Number(p.unit_price ?? 0)]));
  const svcById = new Map((svc ?? []).filter((v) => v.status !== "annule").map((v) => [v.id as string, v]));
  const rows: { quote_id: string; section: string | null; label: string; details: string | null; qty: number; unit_price: number; sort_order: number }[] = [];
  let i = start;
  for (const l of sl ?? []) {
    const v = svcById.get(l.service_id as string);
    if (!v) continue;
    rows.push({ quote_id: quoteId, section: (v.description as string) || "Prestations", label: l.label as string, details: null, qty: Number(l.qty), unit_price: Math.round((price.get(l.id as string) ?? 0) * 100) / 100, sort_order: i++ });
  }
  for (const it of items ?? []) {
    const s = it.stock_items as unknown as { name: string; code: string | null } | null;
    const qty = Number(it.qty) + Number(it.qty_short ?? 0);
    if (!s || qty <= 0) continue;
    rows.push({ quote_id: quoteId, section: "Mobilier et décoration", label: s.name, details: [it.color, it.finish].filter(Boolean).join(" · ") || null, qty, unit_price: 0, sort_order: i++ });
  }
  if (rows.length) await supabase.from("quote_lines").insert(rows);
}

/** Devis depuis une formule : la formule choisie (selon le nombre d'enfants) puis les options cochées. Renvoie le nombre de lignes. */
async function linesFromFormulas(supabase: Awaited<ReturnType<typeof createClient>>, quoteId: string, fd: FormData) {
  const pack = str(fd, "formula");
  const kids = Math.max(1, Math.floor(Number(str(fd, "kids") ?? 20) || 20));
  const guests = Math.max(1, Math.floor(Number(str(fd, "guests") ?? kids) || kids));
  const picked = new Map<string, number>();
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("opt_")) continue;
    const q = Math.floor(Number(v) || 0);
    if (q > 0) picked.set(k.slice(4), q);
  }
  if (!pack && !picked.size) return 0;
  const ids = [...(pack ? [pack] : []), ...picked.keys()];
  const { data } = await supabase.from("formulas").select("*").in("id", ids);
  const byId = new Map(((data ?? []) as Formula[]).map((f) => [f.id, f]));
  const rows: { quote_id: string; section: string; label: string; details: string | null; qty: number; unit_price: number; sort_order: number }[] = [];
  const f0 = pack ? byId.get(pack) : undefined;
  if (f0) {
    const l = formulaLine(f0, kids, guests);
    rows.push({ quote_id: quoteId, section: "Formule", label: l ? `Formule ${f0.name}` : f0.name, details: l?.details ?? f0.description, qty: l?.qty ?? 1, unit_price: l?.unit ?? 0, sort_order: 0 });
  }
  const order = (f: Formula) => FORMULA_CATEGORIES.indexOf(f.category) * 1000 + f.sort_order;
  for (const f of [...picked.keys()].map((id) => byId.get(id)).filter((f): f is Formula => !!f).sort((a, b) => order(a) - order(b))) {
    const l = formulaLine(f, kids, guests, picked.get(f.id));
    if (!l) continue;
    rows.push({ quote_id: quoteId, section: f.category, label: f.name, details: l.details || null, qty: l.qty, unit_price: l.unit, sort_order: rows.length });
  }
  if (rows.length) await supabase.from("quote_lines").insert(rows);
  return rows.length;
}

export async function attachQuoteFile(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  if (!id) return { error: "Devis introuvable." };
  const supabase = await createClient();
  const up = await upload(supabase, `quotes/${id}`, fd.get("file"));
  if (up.error) return { error: up.error };
  if (!up.path) return { error: "Choisissez un fichier." };
  revalidatePath(`/devis/${id}`);
  return { ok: "Fichier joint." };
}

/** Enregistre l'en-tête et toutes les lignes du devis (remplacement complet, simple et sûr). */
export async function saveQuote(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  if (!id) return { error: "Devis introuvable." };
  const supabase = await createClient();
  const { data: q } = await supabase.from("quotes").select("status, event_id").eq("id", id).single();
  if (q && (q.status === "accepte" || q.status === "annule")) return { error: "Ce devis est accepté : dupliquez-le pour le modifier." };
  const sections = fd.getAll("line_section").map(String);
  const labels = fd.getAll("line_label").map(String);
  const details = fd.getAll("line_details").map(String);
  const qtys = fd.getAll("line_qty").map(String);
  const prices = fd.getAll("line_price").map(String);
  const lines = [];
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i].trim();
    if (!label) continue;
    const qty = num(qtys[i]) ?? 1;
    const price = num(prices[i]) ?? 0;
    if (Number.isNaN(qty) || qty <= 0 || Number.isNaN(price) || price < 0) return { error: `Quantité ou prix invalide pour « ${label} ».` };
    lines.push({ quote_id: id, section: sections[i]?.trim() || null, label, details: details[i]?.trim() || null, qty, unit_price: price, sort_order: i });
  }
  const discount = num(str(fd, "discount_mad")) ?? 0;
  const vat = num(str(fd, "vat_rate")) ?? 20;
  const deposit = num(str(fd, "deposit_pct")) ?? 50;
  if ([discount, vat, deposit].some((n) => Number.isNaN(n))) return { error: "Remise, TVA ou acompte invalide." };
  const { error } = await supabase.from("quotes").update({
    title: str(fd, "title") ?? "Décoration", client_id: str(fd, "client_id"), intro: str(fd, "intro"), terms: str(fd, "terms"),
    valid_until: str(fd, "valid_until"), discount_mad: discount, vat_rate: vat, deposit_pct: deposit,
  }).eq("id", id);
  if (error) return fail(error);
  const { error: e1 } = await supabase.from("quote_lines").delete().eq("quote_id", id);
  if (e1) return fail(e1);
  if (lines.length) {
    const { error: e2 } = await supabase.from("quote_lines").insert(lines);
    if (e2) return fail(e2);
  }
  refresh(`/devis/${id}`, q?.event_id ? `/evenements/${q.event_id}` : null);
  return { ok: "Devis enregistré." };
}

export async function setQuoteStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  const status = str(fd, "status") as Quote["status"] | null;
  if (!id || !status || !["brouillon", "envoye", "accepte", "refuse", "annule"].includes(status)) return { error: "Action invalide." };
  const supabase = await createClient();
  const { count } = await supabase.from("quote_lines").select("id", { count: "exact", head: true }).eq("quote_id", id);
  if ((status === "envoye" || status === "accepte") && !count) return { error: "Ajoutez au moins une ligne au devis." };
  const now = new Date().toISOString();
  const { data, error } = await supabase.from("quotes").update({
    status, ...(status === "envoye" ? { sent_at: now } : {}), ...(status === "accepte" || status === "refuse" ? { decided_at: now } : {}),
  }).eq("id", id).select("event_id").single();
  if (error) return fail(error);
  refresh(`/devis/${id}`, data.event_id ? `/evenements/${data.event_id}` : null, "/evenements");
  return { ok: status === "accepte" ? "Devis accepté : le montant est reporté sur l'événement, qui passe en « Confirmé »." : "Statut mis à jour." };
}

export async function duplicateQuote(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  const supabase = await createClient();
  const { data: q } = await supabase.from("quotes").select("*").eq("id", id!).single<Quote>();
  if (!q) return { error: "Devis introuvable." };
  const { data: lines } = await supabase.from("quote_lines").select("*").eq("quote_id", q.id);
  const { data: nq, error } = await supabase.from("quotes").insert({
    event_id: q.event_id, client_id: q.client_id, title: q.title, vat_rate: q.vat_rate, discount_mad: q.discount_mad, deposit_pct: q.deposit_pct,
    intro: q.intro, terms: q.terms, valid_until: q.valid_until,
  }).select("id").single();
  if (error) return fail(error);
  if (lines?.length) await supabase.from("quote_lines").insert(lines.map((l) => ({ quote_id: nq.id, section: l.section, label: l.label, details: l.details, qty: l.qty, unit_price: l.unit_price, sort_order: l.sort_order })));
  refresh();
  return { redirect: `/devis/${nq.id}` };
}

export async function makeInvoice(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "quote_id");
  const kind = str(fd, "kind");
  if (!id || !kind) return { error: "Données incomplètes." };
  const pct = num(str(fd, "pct"));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invoice_from_quote", { p_quote: id, p_kind: kind, p_pct: Number.isNaN(pct) ? null : pct });
  if (error) return fail(error);
  refresh(`/devis/${id}`);
  return { redirect: `/factures/${data}` };
}

function fillTerms(tpl: string, vars: Record<string, string>) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? `{{${k}}}`);
}

export async function makeContract(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "quote_id");
  const supabase = await createClient();
  const { data: q } = await supabase.from("quotes").select("*").eq("id", id!).single<Quote>();
  if (!q) return { error: "Devis introuvable." };
  const [{ data: c }, { data: e }] = await Promise.all([
    supabase.from("company_settings").select("*").single<Company>(),
    q.event_id ? supabase.from("events").select("*").eq("id", q.event_id).maybeSingle<EventRow>() : Promise.resolve({ data: null }),
  ]);
  const body = fillTerms(c?.contract_terms ?? "", {
    devis: q.number, total: money2(q.total_mad), acompte: `${money2(Math.round(q.total_mad * q.deposit_pct) / 100)} (${q.deposit_pct} %)`,
    installation: e?.setup_at ? formatDateTime(e.setup_at) : "à convenir", demontage: e?.teardown_at ? formatDateTime(e.teardown_at) : "à convenir",
  });
  const { data, error } = await supabase.from("contracts").insert({ quote_id: q.id, event_id: q.event_id, client_id: q.client_id, body }).select("id").single();
  if (error) return fail(error);
  refresh(`/devis/${q.id}`);
  return { redirect: `/contrats/${data.id}` };
}

export async function saveContract(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  const body = str(fd, "body");
  if (!id || !body) return { error: "Le texte du contrat est vide." };
  const supabase = await createClient();
  const { error } = await supabase.from("contracts").update({ body }).eq("id", id);
  if (error) return fail(error);
  revalidatePath(`/contrats/${id}`);
  return { ok: "Contrat enregistré." };
}

async function upload(supabase: SupabaseClient, prefix: string, f: FormDataEntryValue | null) {
  if (!(f instanceof File) || f.size === 0) return { path: null as string | null };
  if (!f.type.startsWith("image/") && f.type !== "application/pdf") return { path: null, error: "Photo ou PDF uniquement." };
  if (f.size > 15 * 1024 * 1024) return { path: null, error: "Fichier trop lourd (15 Mo max)." };
  const ext = f.type === "application/pdf" ? "pdf" : "jpg";
  const path = `${prefix}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(CLIENT_DOCS_BUCKET).upload(path, f, { contentType: f.type });
  return error ? { path: null, error: error.message } : { path };
}

export async function setContractStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guardQuote(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  const status = str(fd, "status");
  if (!id || !status) return { error: "Action invalide." };
  const supabase = await createClient();
  const up = await upload(supabase, `contracts/${id}`, fd.get("file"));
  if (up.error) return { error: up.error };
  const { error } = await supabase.from("contracts").update({
    status, ...(status === "signe" ? { signed_at: todayISO() } : {}), ...(up.path ? { signed_file_path: up.path } : {}),
  }).eq("id", id);
  if (error) return fail(error);
  revalidatePath(`/contrats/${id}`);
  return { ok: status === "signe" ? "Contrat marqué signé." : "Statut mis à jour." };
}

export async function addPayment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const invoiceId = str(fd, "invoice_id");
  const amount = num(str(fd, "amount_mad"));
  if (!invoiceId || amount === null || Number.isNaN(amount) || amount <= 0) return { error: "Indiquez le montant reçu." };
  const supabase = await createClient();
  const { data: inv } = await supabase.from("invoices").select("event_id").eq("id", invoiceId).single();
  const proof = await upload(supabase, `payments/${invoiceId}`, fd.get("proof"));
  if (proof.error) return { error: `Justificatif : ${proof.error}` };
  const { error } = await supabase.from("payments").insert({
    invoice_id: invoiceId, event_id: inv?.event_id ?? null, amount_mad: amount, paid_on: str(fd, "paid_on") ?? todayISO(),
    method: str(fd, "method") ?? "Virement", reference: str(fd, "reference"), proof_path: proof.path,
  });
  if (error) return fail(error);
  refresh(`/factures/${invoiceId}`, inv?.event_id ? `/evenements/${inv.event_id}` : null);
  return { ok: "Paiement enregistré : la facture et l'événement sont à jour." };
}

export async function deletePayment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  const supabase = await createClient();
  const { data, error } = await supabase.from("payments").delete().eq("id", id!).select("invoice_id").single();
  if (error) return fail(error);
  refresh(`/factures/${data.invoice_id}`);
  return { ok: "Paiement supprimé." };
}

export async function cancelInvoice(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  const supabase = await createClient();
  const { count } = await supabase.from("payments").select("id", { count: "exact", head: true }).eq("invoice_id", id!);
  if (count) return { error: "Supprimez d'abord les paiements de cette facture." };
  const { error } = await supabase.from("invoices").update({ status: "annulee" }).eq("id", id!);
  if (error) return fail(error);
  refresh(`/factures/${id}`);
  return { ok: "Facture annulée (le numéro reste réservé)." };
}

/** Facture directe, sans devis : un objet court (ex. « Décoration événement ») et un montant HT. */
export async function createInvoice(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const supabase = await createClient();
  const eventId = str(fd, "event_id");
  let clientId = str(fd, "client_id");
  if (eventId && !clientId) {
    const { data: e } = await supabase.from("events").select("client_id").eq("id", eventId).maybeSingle<{ client_id: string | null }>();
    clientId = e?.client_id ?? null;
  }
  if (!clientId) return { error: "Choisissez le client (ou un événement lié à un client)." };
  const ht = num(str(fd, "amount_ht"));
  if (ht == null || Number.isNaN(ht) || ht <= 0) return { error: "Indiquez le montant HT." };
  const vatValue = num(str(fd, "vat_value"));
  const vat = fd.get("with_vat") ? (vatValue == null || Number.isNaN(vatValue) ? 20 : vatValue) : 0;
  const { data, error } = await supabase.from("invoices").insert({
    kind: "totale", event_id: eventId, client_id: clientId,
    vat_rate: vat,
    issue_date: str(fd, "issue_date") ?? todayISO(), notes: str(fd, "notes"),
    payment_method: PAY_METHODS.includes(str(fd, "payment_method") ?? "") ? str(fd, "payment_method") : null,
  }).select("id").single();
  if (error) return fail(error);
  const { error: e2 } = await supabase.from("invoice_lines").insert({
    invoice_id: data.id, label: str(fd, "label") ?? "Décoration événement", qty: 1, unit_price: Math.round(Number(ht) * 100) / 100, sort_order: 0,
  });
  if (e2) return fail(e2);
  const bankLine = str(fd, "bank_line_id");
  if (bankLine) await supabase.from("bank_lines").update({ invoice_id: data.id, client_id: clientId }).eq("id", bankLine);
  refresh(eventId ? `/evenements/${eventId}` : null);
  return { redirect: `/factures/${data.id}` };
}

/** Ajoute au devis les activités & stands choisis pour l'événement (ceux qui n'y sont pas encore) */
export async function addEventActivitiesToQuote(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await guardQuote();
  const id = str(fd, "id");
  if (!id) return { error: "Devis introuvable." };
  const supabase = await createClient();
  const { data: q } = await supabase.from("quotes").select("id, event_id, status").eq("id", id).maybeSingle();
  if (!q?.event_id) return { error: "Ce devis n'est relié à aucun événement." };
  if (q.status === "accepte" || q.status === "annule") return { error: "Devis accepté : dupliquez-le pour le modifier." };
  const [acts, extras, { data: ex }] = await Promise.all([
    loadEventActivities(supabase, q.event_id),
    loadEventExtras(supabase, q.event_id, true),
    supabase.from("quote_lines").select("label, sort_order").eq("quote_id", id),
  ]);
  const have = new Set((ex ?? []).map((l) => String(l.label).trim().toLowerCase()));
  let order = Math.max(0, ...(ex ?? []).map((l) => Number(l.sort_order) + 1));
  const rows = acts.filter((x) => !have.has(x.a.name.trim().toLowerCase())).map(({ a, qty }) => {
    const cat = ACTIVITY_CATS.find((c) => c.key === a.category);
    const perKid = a.category === "atelier" && !a.flat;
    return {
      quote_id: id, section: cat?.label ?? "Animations", label: a.name,
      details: a.category === "stand" ? `Pour ${qty} personnes` : perKid ? `${qty} enfants` : null,
      qty: perKid ? qty : 1, unit_price: perKid ? Number(a.price ?? 0) : activityPrice(a, qty), sort_order: order++,
    };
  });
  for (const x of extras.filter((x) => !have.has(x.label.trim().toLowerCase()))) {
    rows.push({ quote_id: id, section: "Extras", label: x.label, details: x.note, qty: x.qty, unit_price: x.price ?? 0, sort_order: order++ });
  }
  if (!rows.length) return { ok: "Tout est déjà dans le devis." };
  const { error } = await supabase.from("quote_lines").insert(rows);
  if (error) return fail(error);
  refresh(`/devis/${id}`);
  return { ok: `${rows.length} ligne(s) ajoutée(s) au devis.` };
}
