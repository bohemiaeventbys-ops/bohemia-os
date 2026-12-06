"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";
import { renderNewsletterHtml, renderNewsletterText } from "@/lib/newsletter";
import { mailConfigured, sendNewsletterMail } from "@/lib/newsletter-mail";
import { logSensitive } from "@/lib/audit";

const UUID = /^[0-9a-f-]{36}$/i;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function editor() {
  const s = await requireSession();
  return s.can("newsletter.edit") || s.can("newsletter.approve") || s.can("finance.view") ? s : null;
}
async function approver() {
  const s = await requireSession();
  return s.can("newsletter.approve") || s.can("finance.view") ? s : null;
}
async function origin() {
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

/** Ajout d'un abonné : l'accord (date + provenance) est obligatoire. Jamais d'inscription automatique. */
export async function addContact(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await editor())) return { error: "Non autorisé." };
  const email = str(fd, "email")?.toLowerCase();
  const source = str(fd, "consent_source") === "Autre (préciser)" ? str(fd, "consent_other") : str(fd, "consent_source");
  const consentDate = str(fd, "consent_date");
  if (!email || !EMAIL.test(email)) return { error: "Adresse e-mail invalide." };
  if (fd.get("consent") !== "on") return { error: "Cochez « La personne a donné son accord » : sans accord, pas d'inscription." };
  if (!source) return { error: "Indiquez d'où vient l'accord." };
  if (!consentDate || !/^\d{4}-\d{2}-\d{2}$/.test(consentDate)) return { error: "Indiquez la date de l'accord." };
  const brands = ["events", "birthdays"].filter((b) => fd.get(`brand_${b}`) === "on");
  if (!brands.length) return { error: "Choisissez au moins une marque." };
  const supabase = await createClient();
  const { error } = await supabase.from("newsletter_contacts").insert({
    email, first_name: str(fd, "first_name"), city: str(fd, "city"), brands,
    event_types: fd.getAll("event_types").map(String).filter(Boolean).slice(0, 10),
    consent_at: new Date(`${consentDate}T12:00:00Z`).toISOString(), consent_source: source.slice(0, 200), consent_note: str(fd, "consent_note"),
  });
  if (error) return error.message.includes("duplicate") ? { error: "Cette adresse est déjà dans la liste." } : fail(error);
  revalidatePath("/newsletters");
  return { ok: "Abonné ajouté avec son accord." };
}

export async function unsubscribeContact(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await editor()) || !UUID.test(id)) return { ok: false, error: "Non autorisé." };
  const supabase = await createClient();
  const { error } = await supabase.from("newsletter_contacts").update({ unsubscribed_at: new Date().toISOString() }).eq("id", id).is("unsubscribed_at", null);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/newsletters");
  return { ok: true };
}

export async function createCampaign(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await editor())) return { error: "Non autorisé." };
  const title = str(fd, "title");
  if (!title) return { error: "Donnez un nom à la campagne." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("newsletter_campaigns").insert({
    title: title.slice(0, 120), subject: title.slice(0, 150), brand: str(fd, "brand") === "birthdays" ? "birthdays" : "events", is_test: fd.get("is_test") === "on",
  }).select("id").single();
  if (error) return fail(error);
  revalidatePath("/newsletters");
  return { redirect: `/newsletters/${data.id}` };
}

export async function saveCampaign(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await editor())) return { error: "Non autorisé." };
  const id = str(fd, "id");
  if (!id || !UUID.test(id)) return { error: "Campagne invalide." };
  const supabase = await createClient();
  const { error } = await supabase.from("newsletter_campaigns").update({
    title: (str(fd, "title") ?? "Sans titre").slice(0, 120), subject: (str(fd, "subject") ?? "").slice(0, 150), body: (str(fd, "body") ?? "").slice(0, 20000),
    brand: str(fd, "brand") === "birthdays" ? "birthdays" : "events", filter_city: str(fd, "filter_city"), filter_event_type: str(fd, "filter_event_type"),
    status: fd.get("submit_for_review") === "1" ? "a_valider" : undefined, submitted_at: fd.get("submit_for_review") === "1" ? new Date().toISOString() : undefined,
  }).eq("id", id);
  if (error) return error.message.includes("row-level") ? { error: "Campagne déjà validée : elle ne peut plus être modifiée." } : fail(error);
  revalidatePath(`/newsletters/${id}`);
  return { ok: fd.get("submit_for_review") === "1" ? "Envoyée pour validation." : "Brouillon enregistré." };
}

export async function approveCampaign(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await approver()) || !UUID.test(id)) return { ok: false, error: "Seule une personne autorisée peut valider." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("newsletter_approve", { p_campaign: id });
  if (error) return { ok: false, error: error.message };
  await logSensitive("newsletter_validee", id);
  revalidatePath(`/newsletters/${id}`);
  return { ok: true };
}

/** Envoi (après validation) : liste figée, désabonnés exclus, par lots. Campagne de test : rien ne part. */
export async function sendCampaign(id: string): Promise<{ ok: boolean; error?: string; sent?: number; remaining?: number }> {
  if (!(await approver()) || !UUID.test(id)) return { ok: false, error: "Non autorisé." };
  const supabase = await createClient();
  const { data: k } = await supabase.from("newsletter_campaigns").select("*").eq("id", id).maybeSingle();
  if (!k) return { ok: false, error: "Campagne introuvable." };
  if (k.status === "validee") {
    if (!k.is_test && !mailConfigured()) return { ok: false, error: "Le service d'e-mail n'est pas encore configuré : l'envoi réel est impossible." };
    const { error } = await supabase.rpc("newsletter_prepare", { p_campaign: id });
    if (error) return { ok: false, error: error.message };
    await logSensitive(k.is_test ? "newsletter_test" : "newsletter_envoi", id);
    if (k.is_test) { revalidatePath(`/newsletters/${id}`); return { ok: true, sent: 0, remaining: 0 }; }
  } else if (k.status !== "envoi") return { ok: false, error: "La campagne doit être validée avant l'envoi." };

  // Envoi d'un lot (la liste ne contient que des contacts encore abonnés : on revérifie juste avant)
  const admin = createAdminClient();
  const { data: batch } = await admin.from("newsletter_sends").select("id, contact_id, email").eq("campaign_id", id).eq("status", "a_envoyer").limit(50);
  const base = await origin();
  let sent = 0;
  for (const row of batch ?? []) {
    const { data: c } = await admin.from("newsletter_contacts").select("first_name, unsubscribe_token, unsubscribed_at").eq("id", row.contact_id).maybeSingle();
    if (!c || c.unsubscribed_at) { await admin.from("newsletter_sends").update({ status: "erreur", error: "Désabonné entre-temps" }).eq("id", row.id); continue; }
    const unsub = `${base}/newsletter/desabonnement/${c.unsubscribe_token}`;
    const r = await sendNewsletterMail(row.email, k.subject, renderNewsletterHtml(k, { firstName: c.first_name, unsubscribeUrl: unsub }), renderNewsletterText(k, { firstName: c.first_name, unsubscribeUrl: unsub }), unsub);
    await admin.from("newsletter_sends").update(r.ok ? { status: "envoye", sent_at: new Date().toISOString(), error: null } : { status: "erreur", error: r.error }).eq("id", row.id);
    if (r.ok) sent++;
  }
  const { count } = await admin.from("newsletter_sends").select("id", { count: "exact", head: true }).eq("campaign_id", id).eq("status", "a_envoyer");
  if (!count) await admin.from("newsletter_campaigns").update({ status: "envoyee", sent_at: new Date().toISOString() }).eq("id", id);
  revalidatePath(`/newsletters/${id}`);
  return { ok: true, sent, remaining: count ?? 0 };
}
