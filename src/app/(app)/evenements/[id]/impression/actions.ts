"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { PrintLine, PrintOrder } from "@/lib/print";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
const can = async () => {
  const s = await requireSession();
  return { s, ok: s.can("events.manage") || s.can("design.manage") || s.can("purchases.manage") };
};
const done = (eventId: string) => { revalidatePath(`/evenements/${eventId}`); revalidatePath(`/evenements/${eventId}/fiche`); };
const sqlHint = (m: string) => (/print_order|relation .* does not exist/.test(m) ? "Installez d'abord le SQL « impression » dans Supabase." : m);

export type PrintDraft = {
  id?: string; supplier_id: string | null; title: string; needed_by: string | null; notes: string; status?: PrintOrder["status"];
  lines: PrintLine[]; amount?: number | null;
};

/** Crée ou modifie une commande d'impression avec ses lignes. Renvoie son id (les fichiers sont envoyés ensuite par le navigateur). */
export async function savePrintOrder(eventId: string, d: PrintDraft): Promise<R<{ id: string }>> {
  const { s, ok } = await can();
  if (!ok) return { ok: false, error: "Permission refusée." };
  if (!UUID.test(eventId)) return { ok: false, error: "Événement invalide." };
  const lines = (d.lines ?? []).map((l, i) => ({
    support: String(l.support ?? "").trim().slice(0, 120), finish: l.finish ? String(l.finish).slice(0, 120) : null,
    width_cm: Number(l.width_cm) > 0 ? Number(l.width_cm) : null, height_cm: Number(l.height_cm) > 0 ? Number(l.height_cm) : null,
    qty: Math.max(1, Math.floor(Number(l.qty) || 1)), meters: Number(l.meters) >= 0 && l.meters !== null && String(l.meters) !== "" ? Number(l.meters) : null,
    note: l.note ? String(l.note).slice(0, 300) : null, sort_order: i,
  })).filter((l) => l.support);
  const supabase = await createClient();
  const row = {
    event_id: eventId, supplier_id: d.supplier_id && UUID.test(d.supplier_id) ? d.supplier_id : null,
    title: d.title?.trim().slice(0, 160) || null, needed_by: d.needed_by || null, notes: d.notes?.trim().slice(0, 2000) || null,
    ...(d.status ? { status: d.status } : {}),
  };
  let id = d.id && UUID.test(d.id) ? d.id : undefined;
  if (id) {
    const { error } = await supabase.from("print_orders").update(row).eq("id", id);
    if (error) return { ok: false, error: sqlHint(error.message) };
    const { error: e2 } = await supabase.from("print_order_lines").delete().eq("order_id", id);
    if (e2) return { ok: false, error: e2.message };
  } else {
    const { data, error } = await supabase.from("print_orders").insert(row).select("id").single();
    if (error) return { ok: false, error: sqlHint(error.message) };
    id = data.id as string;
  }
  if (lines.length) {
    const { error } = await supabase.from("print_order_lines").insert(lines.map((l) => ({ ...l, order_id: id })));
    if (error) return { ok: false, error: error.message };
  }
  if (s.can("finance.view") && d.amount !== undefined) {
    const amt = d.amount === null || Number.isNaN(Number(d.amount)) ? null : Math.max(0, Number(d.amount));
    await supabase.from("print_order_prices").upsert({ order_id: id, event_id: eventId, amount_mad: amt });
  }
  done(eventId);
  return { ok: true, id: id! };
}

export async function registerPrintFiles(eventId: string, orderId: string, files: { path: string; preview_path: string | null; name: string }[]): Promise<R> {
  const { ok } = await can();
  if (!ok) return { ok: false, error: "Permission refusée." };
  const clean = files.filter((f) => f.path.startsWith(`${eventId}/${orderId}/`) && (!f.preview_path || f.preview_path.startsWith(`${eventId}/${orderId}/`)));
  if (!clean.length) return { ok: true };
  const supabase = await createClient();
  const { error } = await supabase.from("print_order_files").insert(clean.map((f) => ({ order_id: orderId, path: f.path, preview_path: f.preview_path, name: f.name.slice(0, 200) })));
  if (error) return { ok: false, error: error.message };
  done(eventId);
  return { ok: true };
}

export async function deletePrintFile(eventId: string, fileId: string): Promise<R> {
  const { ok } = await can();
  if (!ok || !UUID.test(fileId)) return { ok: false, error: "Permission refusée." };
  const supabase = await createClient();
  const { data } = await supabase.from("print_order_files").delete().eq("id", fileId).select("path, preview_path");
  const paths = (data ?? []).flatMap((f) => [f.path as string, f.preview_path as string | null]).filter((p): p is string => !!p);
  if (paths.length) await supabase.storage.from("print-files").remove(paths);
  done(eventId);
  return { ok: true };
}

export async function setPrintStatus(eventId: string, orderId: string, status: PrintOrder["status"]): Promise<R> {
  const { ok } = await can();
  if (!ok || !UUID.test(orderId)) return { ok: false, error: "Permission refusée." };
  const supabase = await createClient();
  const { error } = await supabase.from("print_orders").update({ status }).eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  done(eventId);
  return { ok: true };
}

export async function deletePrintOrder(eventId: string, orderId: string): Promise<R> {
  const { ok } = await can();
  if (!ok || !UUID.test(orderId)) return { ok: false, error: "Permission refusée." };
  const supabase = await createClient();
  const { data: f } = await supabase.from("print_order_files").select("path, preview_path").eq("order_id", orderId);
  const { error } = await supabase.from("print_orders").delete().eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  const paths = (f ?? []).flatMap((x) => [x.path as string, x.preview_path as string | null]).filter((p): p is string => !!p);
  if (paths.length) await supabase.storage.from("print-files").remove(paths);
  done(eventId);
  return { ok: true };
}
