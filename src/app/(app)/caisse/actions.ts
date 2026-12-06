"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePerm } from "@/lib/auth";
import { str, type ActionResult } from "@/lib/action";
import { isValidISODate } from "@/lib/dates";

const BUCKET = "cash-docs";

async function upload(file: FormDataEntryValue | null): Promise<string | null | "bad"> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (!(file.type.startsWith("image/") || file.type === "application/pdf") || file.size > 9.5 * 1024 * 1024) return "bad";
  const ext = file.type === "application/pdf" ? "pdf" : "jpg";
  const path = `${new Date().toISOString().slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await createAdminClient().storage.from(BUCKET).upload(path, file, { contentType: file.type });
  return error ? "bad" : path;
}

export async function addCashLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const date = str(fd, "op_date");
  const label = str(fd, "label");
  const amount = Number((str(fd, "amount") ?? "").replace(/\s/g, "").replace(",", "."));
  const kind = str(fd, "kind") === "entree" ? "entree" : "sortie";
  if (!date || !isValidISODate(date)) return { error: "Indiquez la date." };
  if (!label) return { error: "Écrivez le libellé." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Indiquez le montant." };
  const path = await upload(fd.get("file"));
  if (path === "bad") return { error: "Le bon doit être une photo ou un PDF (10 Mo max)." };
  const supabase = await createClient();
  const { error } = await supabase.from("bank_lines").insert({
    account: "especes", op_date: date, label, credit: kind === "entree" ? amount : 0, debit: kind === "sortie" ? amount : 0,
    no_invoice: kind === "sortie", attachment_path: path, category: "Caisse",
  });
  if (error) return { error: "Erreur. Réessayez." };
  revalidatePath("/caisse");
  return { ok: "✅ Enregistré" };
}

export async function attachCashProof(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "id");
  const path = await upload(fd.get("file"));
  if (!id || !path) return { error: "Choisissez la photo du bon." };
  if (path === "bad") return { error: "Le bon doit être une photo ou un PDF (10 Mo max)." };
  const supabase = await createClient();
  const { error } = await supabase.from("bank_lines").update({ attachment_path: path }).eq("id", id).eq("account", "especes");
  if (error) return { error: "Erreur. Réessayez." };
  revalidatePath("/caisse");
  return { ok: "✅ Bon ajouté" };
}

export async function deleteCashLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "id");
  const supabase = await createClient();
  const { data, error } = await supabase.from("bank_lines").delete().eq("id", id!).eq("account", "especes").select("attachment_path");
  if (error) return { error: "Erreur. Réessayez." };
  const p = data?.[0]?.attachment_path as string | null | undefined;
  if (p) await createAdminClient().storage.from(BUCKET).remove([p]);
  revalidatePath("/caisse");
  return { ok: "Ligne supprimée." };
}
