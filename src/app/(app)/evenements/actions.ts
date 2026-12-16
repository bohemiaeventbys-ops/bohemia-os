"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { fail, str, type ActionResult } from "@/lib/action";
import { localToISO } from "@/lib/dates";

function ts(fd: FormData, date: string | null, key: string) {
  const t = str(fd, key);
  if (!t) return null;
  const d = str(fd, `${key}_date`) ?? date;
  return d ? localToISO(d, t) : null;
}

/** « anniversaire:formule » = anniversaire avec une formule (gâteau + déco) ; sinon champs formule vidés. */
function formulaFields(fd: FormData): { formula_id: string | null; kids: number | null } | null {
  const formule = str(fd, "event_type") === "anniversaire:formule";
  const fid = str(fd, "formula_id");
  const kids = Number(str(fd, "kids"));
  if (!formule) return fd.has("formula_id") ? { formula_id: null, kids: null } : null;
  return { formula_id: fid && /^[0-9a-f-]{36}$/i.test(fid) ? fid : null, kids: Number.isInteger(kids) && kids > 0 ? kids : null };
}

function payload(fd: FormData) {
  // La date peut manquer : l'événement reste alors une demande (brouillon) tant qu'elle n'est pas connue.
  const date = str(fd, "event_date");
  const type = str(fd, "event_type") ?? "autre";
  return {
    ...(formulaFields(fd) ?? {}),
    name: str(fd, "name"),
    event_type: type.startsWith("anniversaire") ? "anniversaire" : type,
    status: ((st) => (!date && !["prospect", "devis_envoye", "option", "annule"].includes(st) ? "prospect" : st))(str(fd, "status") ?? (date ? "confirme" : "prospect")),
    client_name: str(fd, "client_name"),
    client_phone: str(fd, "client_phone"),
    event_date: date,
    address: str(fd, "address"),
    load_at: ts(fd, date, "load"),
    delivery_at: ts(fd, date, "delivery"),
    setup_at: ts(fd, date, "setup"),
    start_at: ts(fd, date, "start"),
    end_at: ts(fd, date, "end"),
    teardown_at: ts(fd, date, "teardown"),
    manager_id: str(fd, "manager_id"),
    notes: str(fd, "notes"),
    ...(fd.has("extras_notes") ? { extras_notes: str(fd, "extras_notes") } : {}),
    access_notes: str(fd, "access_notes"),
    guests: (() => { const n = Number(str(fd, "guests")); return Number.isInteger(n) && n > 0 ? n : null; })(),
    site_contact_name: str(fd, "site_contact_name"),
    site_contact_phone: str(fd, "site_contact_phone"),
    ...(fd.has("child_name") ? { child_name: str(fd, "child_name"), child_age: str(fd, "child_age") } : {}),
    ...(fd.has("theme") ? { theme: str(fd, "theme") } : {}),
    ...(fd.has("activity") ? { activity: (["birthdays", "collab"].includes(str(fd, "activity") ?? "") ? str(fd, "activity") : "events") } : {}),
    ...(fd.has("city") ? { city: str(fd, "city") } : {}),
    ...(fd.has("brief") ? { brief: str(fd, "brief") } : {}),
  };
}

/** Relie l'événement à une fiche client : choisie dans la liste, ou créée à partir du nom saisi. */
async function withClient(supabase: Awaited<ReturnType<typeof createClient>>, fd: FormData, p: NonNullable<ReturnType<typeof payload>>) {
  let clientId = str(fd, "client_id");
  const email = str(fd, "client_email")?.toLowerCase() ?? null;
  const caddr = str(fd, "client_address");
  const extra = { ...(email ? { email } : {}), ...(caddr ? { address: caddr } : {}) };
  if (clientId && Object.keys(extra).length) await supabase.from("clients").update(extra).eq("id", clientId);
  if (clientId) {
    const { data: c } = await supabase.from("clients").select("name, phone").eq("id", clientId).maybeSingle();
    if (c) return { ...p, client_id: clientId, client_name: c.name as string, client_phone: (c.phone as string | null) ?? p.client_phone };
  }
  if (p.client_name) {
    const { data: found } = await supabase.from("clients").select("id").ilike("name", p.client_name).limit(1).maybeSingle();
    if (found) {
      clientId = found.id as string;
      if (Object.keys(extra).length) await supabase.from("clients").update(extra).eq("id", clientId);
    } else {
      const { data: created } = await supabase.from("clients").insert({ name: p.client_name, phone: p.client_phone, ...extra }).select("id").single();
      clientId = (created?.id as string | undefined) ?? null;
    }
  }
  return { ...p, client_id: clientId };
}

export async function createEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const p0 = payload(fd);
  if (!p0?.name) return { error: "Indiquez le nom ou le type de l'événement." };
  const supabase = await createClient();
  const p = await withClient(supabase, fd, p0);
  const { data, error } = await supabase.from("events").insert({ ...p, created_by: s.employee.id }).select("id").single();
  if (error) return /formula_id|kids/.test(error.message) ? { error: "Installez d'abord la mise à jour « anniversaires » dans Supabase." } : fail(error);
  revalidatePath("/evenements");
  return { redirect: `/evenements/${data.id}` };
}

/** « Nouvel événement » avec design et matériel : crée l'événement et renvoie son id (le navigateur envoie ensuite le design et réserve le stock). */
export async function createEventWithId(fd: FormData): Promise<{ id: string } | { error: string }> {
  const r = await createEvent(null, fd);
  const id = r?.redirect?.split("/").pop();
  if (id) return { id };
  return { error: r?.error ?? "Création impossible." };
}

export async function updateEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const p0 = payload(fd);
  if (!id || !p0?.name) return { error: "Indiquez le nom de l'événement." };
  const supabase = await createClient();
  const p = await withClient(supabase, fd, p0);
  const { data, error } = await supabase.from("events").update(p).eq("id", id).select("id");
  if (error) return /formula_id|kids/.test(error.message) ? { error: "Installez d'abord la mise à jour « anniversaires » dans Supabase." } : fail(error);
  if (!data?.length) return { error: "Modification non autorisée." };
  revalidatePath(`/evenements/${id}`);
  return { redirect: `/evenements/${id}` };
}

export async function addTeamMember(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const emp = str(fd, "employee_id");
  if (!id || !emp) return { error: "Choisissez un employé." };
  const supabase = await createClient();
  const { error } = await supabase.from("event_team").insert({ event_id: id, employee_id: emp, role_label: str(fd, "role_label") });
  if (error) return fail(error);
  revalidatePath(`/evenements/${id}`);
  return { ok: "Ajouté à l'équipe (notifié)." };
}

export async function removeTeamMember(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const emp = str(fd, "employee_id");
  const supabase = await createClient();
  const { error } = await supabase.from("event_team").delete().eq("event_id", id!).eq("employee_id", emp!);
  if (error) return fail(error);
  revalidatePath(`/evenements/${id}`);
  return { ok: "Retiré." };
}

function amount(fd: FormData, key: string) {
  const v = str(fd, key);
  if (!v) return null;
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export async function saveFinances(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("finance.view")) return { error: "Réservé à la direction et à la commerciale." };
  const id = str(fd, "id");
  if (!id) return { error: "Événement introuvable." };
  const status = str(fd, "payment_status") ?? "non_paye";
  const supabase = await createClient();
  const { error } = await supabase.from("event_finances").upsert({
    event_id: id,
    budget_mad: amount(fd, "budget_mad"),
    quote_mad: amount(fd, "quote_mad"),
    paid_mad: amount(fd, "paid_mad"),
    payment_status: ["non_paye", "acompte", "paye"].includes(status) ? status : "non_paye",
    notes: str(fd, "finance_notes"),
  });
  if (error) return fail(error);
  revalidatePath(`/evenements/${id}`);
  revalidatePath("/evenements");
  return { ok: "Montants enregistrés." };
}

/* ------------------------- Matériaux à acheter / fabriquer ------------------------- */
export async function addMaterial(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const eventId = str(fd, "event_id");
  const label = str(fd, "label");
  if (!eventId || !label) return { error: "Écrivez le matériau." };
  const q = Number((str(fd, "qty") ?? "").replace(",", "."));
  const supabase = await createClient();
  const { error } = await supabase.from("event_materials").insert({
    event_id: eventId, label, qty: Number.isFinite(q) && q > 0 ? q : null, unit: str(fd, "unit"), note: str(fd, "note"),
  });
  if (error) return fail(error);
  revalidatePath(`/evenements/${eventId}`);
  return { ok: "Ajouté." };
}

export async function deleteMaterial(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const eventId = str(fd, "event_id");
  if (!id) return { error: "Action invalide." };
  const supabase = await createClient();
  const { error } = await supabase.from("event_materials").delete().eq("id", id);
  if (error) return fail(error);
  if (eventId) revalidatePath(`/evenements/${eventId}`);
  return { ok: "Retiré." };
}

/* ------------------------- Équipe : affectations ------------------------- */
const ROLE_KEYS = ["commercial", "infographiste", "atelier", "magasinier", "chauffeur", "installateur", "responsable"];

export async function addAssignment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("events.manage")) return { error: "Réservé aux responsables des événements." };
  const eventId = str(fd, "event_id");
  const who = str(fd, "employee_id");
  const role = str(fd, "role");
  if (!eventId || !role || !ROLE_KEYS.includes(role)) return { error: "Choisissez la personne et son rôle." };
  const external = who === "externe";
  const extName = str(fd, "external_name");
  if (!who || (external && !extName)) return { error: external ? "Écrivez le nom du renfort." : "Choisissez la personne." };
  const day = str(fd, "day");
  const start = day && str(fd, "start") ? localToISO(day, str(fd, "start")!) : null;
  let end = day && str(fd, "end") ? localToISO(day, str(fd, "end")!) : null;
  if (start && end && end <= start) end = new Date(new Date(end).getTime() + 86400000).toISOString(); // fin après minuit
  const supabase = await createClient();
  const { data: row, error } = await supabase.from("event_assignments").insert({
    event_id: eventId, employee_id: external ? null : who, external_name: external ? extName : null, external_phone: external ? str(fd, "external_phone") : null,
    role, mission: str(fd, "mission"), start_at: start, end_at: end, is_lead: fd.get("is_lead") === "on", vehicle_id: str(fd, "vehicle_id"),
  }).select("id").single();
  if (error) return fail(error);
  revalidatePath(`/evenements/${eventId}`);
  revalidatePath(`/evenements/${eventId}/fiche`);
  revalidatePath("/semaine");
  // Véhicule déjà parti au même moment ?
  const veh = str(fd, "vehicle_id");
  if (veh && start) {
    const { data: vo } = await supabase.from("event_assignments").select("events(name)").eq("vehicle_id", veh).neq("id", row.id)
      .lt("start_at", end ?? new Date(new Date(start).getTime() + 3600000).toISOString()).gt("end_at", start).limit(1);
    const v = (vo ?? [])[0] as unknown as { events: { name: string } | null } | undefined;
    if (v) return { ok: `Ajouté. Attention : ce véhicule est déjà prévu au même moment (${v.events?.name ?? "autre mission"}).` };
  }
  // Déjà prise ailleurs au même moment ?
  if (!external && start) {
    const { data: others } = await supabase.from("event_assignments").select("start_at, end_at, events(name)")
      .eq("employee_id", who).neq("id", row.id).lt("start_at", end ?? new Date(new Date(start).getTime() + 3600000).toISOString())
      .gt("end_at", start);
    const o = (others ?? [])[0] as unknown as { events: { name: string } | null } | undefined;
    if (o) return { ok: `Ajouté. Attention : cette personne est déjà prise au même moment (${o.events?.name ?? "autre mission"}).` };
  }
  return { ok: "Ajouté : la mission apparaît dans son planning." };
}

export async function removeAssignment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const eventId = str(fd, "event_id");
  if (!id) return { error: "Action invalide." };
  const supabase = await createClient();
  const { error } = await supabase.from("event_assignments").delete().eq("id", id);
  if (error) return fail(error);
  if (eventId) { revalidatePath(`/evenements/${eventId}`); revalidatePath(`/evenements/${eventId}/fiche`); }
  revalidatePath("/semaine");
  return { ok: "Retiré." };
}

export async function saveGuests(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const n = Number(str(fd, "guests"));
  if (!id || !Number.isInteger(n) || n < 0 || n > 100000) return { error: "Nombre invalide." };
  const supabase = await createClient();
  const { error } = await supabase.from("events").update({ guests: n || null }).eq("id", id);
  if (error) return fail(error);
  revalidatePath(`/evenements/${id}`);
  return { ok: "Enregistré." };
}

const digits = (v: string | null) => (v ?? "").replace(/\D/g, "").replace(/^212/, "0").replace(/^00212/, "0");

/** Création rapide (pendant un appel) : activité, client existant ou nouveau, type, et ce qui est connu. Enregistré en brouillon. */
export async function createDraftEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("events.manage")) return { error: "Vous n'avez pas le droit de créer un événement." };
  const supabase = await createClient();
  const act = str(fd, "activity");
  const activity = act === "birthdays" || act === "collab" ? act : "events";
  const type = str(fd, "event_type") ?? (activity === "birthdays" ? "anniversaire" : "autre");
  const date = str(fd, "event_date");
  const status = ["prospect", "option", "confirme"].includes(str(fd, "status") ?? "") ? str(fd, "status")! : "prospect";
  if (status === "confirme" && !date) return { error: "Un événement confirmé a besoin d'une date. Gardez « Demande » ou « Option » si la date n'est pas fixée." };

  // Client : celui choisi, sinon un client déjà connu avec ce téléphone ou ce nom, sinon un nouveau.
  let clientId = str(fd, "client_id");
  let clientName = str(fd, "client_name");
  const phone = str(fd, "client_phone");
  if (clientId) {
    const { data: c } = await supabase.from("clients").select("name, phone").eq("id", clientId).maybeSingle();
    if (!c) return { error: "Client introuvable." };
    clientName = c.name as string;
  } else if (clientName || phone) {
    const { data: all } = await supabase.from("clients").select("id, name, phone, whatsapp").limit(5000);
    const p = digits(phone);
    const found = (all ?? []).find((c) => (p.length >= 8 && [c.phone, c.whatsapp].some((x) => digits(x as string | null).endsWith(p.slice(-9))))
      || (clientName && (c.name as string).trim().toLowerCase() === clientName.trim().toLowerCase()));
    if (found) { clientId = found.id as string; clientName = found.name as string; }
    else {
      if (!clientName) return { error: "Indiquez le nom du nouveau client." };
      const { data: created, error } = await supabase.from("clients").insert({ name: clientName, phone, whatsapp: phone, city: str(fd, "city") }).select("id").single();
      if (error) return fail(error);
      clientId = created.id as string;
    }
  }
  const typeLabel: Record<string, string> = { mariage: "Mariage", anniversaire: "Anniversaire", baby_shower: "Baby shower", bapteme: "Baptême", corporate: "Corporate", ramadan: "Ramadan", stand: "Stand", ohmybox: "OHMYBOX", autre: "Événement" };
  const child = str(fd, "child_name");
  const name = str(fd, "name") ?? [activity === "collab" ? "Collab" : type === "anniversaire" && child ? `Anniversaire ${child}` : typeLabel[type] ?? "Événement", clientName].filter(Boolean).join(" · ");
  const { data, error } = await supabase.from("events").insert({
    name, activity, event_type: type, status, event_date: date, city: str(fd, "city"), manager_id: str(fd, "manager_id"),
    client_id: clientId, client_name: clientName, client_phone: phone, child_name: child, created_by: s.employee.id,
  }).select("id").single();
  if (error) return fail(error);
  if (activity === "collab" && (s.can("finance.view") || s.can("quotes.make"))) await supabase.from("event_collabs").insert({ event_id: data.id, instagram: str(fd, "instagram") });
  revalidatePath("/evenements");
  return { redirect: activity === "collab" ? `/evenements/${data.id}?section=collab` : `/evenements/${data.id}?nouveau=1` };
}

/** Dupliquer : reprend la structure (type, client, lieu, brief, options, tâches utiles) dans un nouveau brouillon sans date ni réservation. */
export async function duplicateEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("events.manage")) return { error: "Vous n'avez pas le droit de créer un événement." };
  const id = str(fd, "id");
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("*").eq("id", id!).maybeSingle();
  if (!e) return { error: "Événement introuvable." };
  const keep = ["event_type", "activity", "client_id", "client_name", "client_phone", "address", "city", "guests", "formula_id", "kids", "theme", "brief", "notes", "access_notes", "extras_notes", "site_contact_name", "site_contact_phone", "manager_id"] as const;
  const copy: Record<string, unknown> = Object.fromEntries(keep.filter((k) => k in e).map((k) => [k, e[k]]));
  const { data: n, error } = await supabase.from("events").insert({ ...copy, name: `${e.name} (copie)`, status: "prospect", event_date: null, duplicated_from: e.id, created_by: s.employee.id }).select("id").single();
  if (error) return fail(error);
  // Tâches ajoutées à la main (les automatiques reviennent seules à la confirmation) : sans date, à refaire.
  const { data: tasks } = await supabase.from("tasks").select("title, description, instructions, expected_result, assignee_id, department_id, priority, requires_validation").eq("event_id", e.id).or("auto_generated.is.null,auto_generated.eq.false");
  if (tasks?.length) await supabase.from("tasks").insert(tasks.map((t) => ({ ...t, event_id: n.id, status: "a_faire", created_by: s.employee.id })));
  // Options choisies (extras) : même liste, sans prix figés
  const { data: extras } = await supabase.from("event_extras").select("*").eq("event_id", e.id);
  if (extras?.length) await supabase.from("event_extras").insert(extras.map(({ id: _i, event_id: _e, created_at: _c, ...x }) => ({ ...x, event_id: n.id })));
  revalidatePath("/evenements");
  return { redirect: `/evenements/${n.id}?nouveau=1` };
}
