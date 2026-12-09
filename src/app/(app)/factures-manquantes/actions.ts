"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { str, type ActionResult } from "@/lib/action";

const allowed = (s: Awaited<ReturnType<typeof requireSession>>) => s.can("finance.view") || s.can("invoices.missing");
const who = (s: Awaited<ReturnType<typeof requireSession>>) => `${s.employee.first_name ?? ""}`.trim() || "équipe";
const today = () => new Date().toISOString().slice(0, 10);

function fileOf(fd: FormData): File | null {
  const f = fd.get("file");
  return f instanceof File && f.size > 0 ? f : null;
}
const okType = (f: File) => f.type.startsWith("image/") || f.type === "application/pdf";
const ext = (f: File) => (f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : "jpg");

/** Trouve un fournisseur par son nom (sans tenir compte des majuscules), sinon le crée. */
async function supplierId(db: ReturnType<typeof createAdminClient>, name: string) {
  const { data } = await db.from("suppliers").select("id").ilike("name", name).limit(1);
  if (data?.[0]) return data[0].id as string;
  const { data: c } = await db.from("suppliers").insert({ name, kind: "fournisseur" }).select("id").single();
  return (c?.id as string) ?? null;
}

/** Achat : joindre la facture d'un paiement « à compléter » (et corriger le fournisseur / n°). */
export async function addMissingPurchase(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!allowed(s)) return { error: "Accès refusé." };
  const id = str(fd, "id");
  const f = fileOf(fd);
  const name = str(fd, "supplier");
  const num = str(fd, "number");
  if (!id) return { error: "Ligne introuvable." };
  if (!f && !name && !num) return { error: "Ajoutez la photo / le PDF de la facture, ou corrigez le nom." };
  if (f && !okType(f)) return { error: "La facture doit être une photo ou un PDF." };
  const db = createAdminClient();
  const { data: e } = await db.from("expenses").select("id, notes, reconcile").eq("id", id).maybeSingle();
  if (!e) return { error: "Ligne introuvable." };
  const patch: Record<string, unknown> = {};
  if (f) {
    const path = `expenses/manquantes/${id}-${Date.now()}.${ext(f)}`;
    const up = await db.storage.from("purchase-files").upload(path, f, { contentType: f.type });
    if (up.error) return { error: `Le fichier n'a pas pu être envoyé : ${up.error.message}` };
    patch.invoice_path = path;
    if (e.reconcile === "a_completer") patch.reconcile = "banque";
  }
  if (name) {
    const sid = await supplierId(db, name);
    if (sid) { patch.supplier_id = sid; patch.label = name; }
  }
  if (num) patch.invoice_number = num;
  patch.notes = `${e.notes ? `${e.notes} ` : ""}[${f ? "Facture ajoutée" : "Corrigé"} par ${who(s)} le ${today()}]`.trim();
  const { error } = await db.from("expenses").update(patch).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/factures-manquantes");
  return { ok: f ? "Facture ajoutée, merci !" : "Corrigé." };
}

/** Vente : joindre la facture d'un virement reçu (et noter le client / n°). */
export async function addMissingSale(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!allowed(s)) return { error: "Accès refusé." };
  const id = str(fd, "id");
  const f = fileOf(fd);
  const client = str(fd, "client");
  const num = str(fd, "number");
  if (!id) return { error: "Ligne introuvable." };
  if (!f && !client && !num) return { error: "Ajoutez la facture, ou le nom du client." };
  if (f && !okType(f)) return { error: "La facture doit être une photo ou un PDF." };
  const db = createAdminClient();
  const { data: b } = await db.from("bank_lines").select("id, note").eq("id", id).maybeSingle();
  if (!b) return { error: "Ligne introuvable." };
  const patch: Record<string, unknown> = {};
  if (f) {
    const path = `ventes/manquantes/${id}-${Date.now()}.${ext(f)}`;
    const up = await db.storage.from("purchase-files").upload(path, f, { contentType: f.type });
    if (up.error) return { error: `Le fichier n'a pas pu être envoyé : ${up.error.message}` };
    patch.invoice_file = path;
  }
  const bits = [client && `client : ${client}`, num && `facture n° ${num}`].filter(Boolean).join(", ");
  patch.note = `${b.note ? `${b.note} ` : ""}[${bits || "Facture ajoutée"} — ${who(s)} le ${today()}]`.trim();
  const { error } = await db.from("bank_lines").update(patch).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/factures-manquantes");
  return { ok: f ? "Facture ajoutée, merci !" : "Noté." };
}
