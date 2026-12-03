"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { FILE_CATS, FILE_SECTIONS, SHARED_BUCKET } from "@/lib/shared-files";

type R = { ok: true } | { ok: false; error: string };

export async function registerSharedFile(input: { section: string; category: string; title: string; path: string; mime: string; size: number; restricted: boolean }): Promise<R> {
  const s = await requireSession();
  const prices = s.can("finance.view") || s.can("quotes.make");
  if (!FILE_SECTIONS.some((x) => x.key === input.section) || !FILE_CATS.some((x) => x.key === input.category)) return { ok: false, error: "Rubrique invalide." };
  if (input.restricted && !prices) return { ok: false, error: "Fichier réservé : non autorisé." };
  const expect = `${input.restricted ? "prive/" : ""}${input.section}/`;
  if (!input.path.startsWith(expect) || input.path.includes("..")) return { ok: false, error: "Fichier invalide." };
  const supabase = await createClient();
  const { error } = await supabase.from("shared_files").insert({
    section: input.section, category: input.category, title: input.title.trim().slice(0, 160) || "Fichier",
    path: input.path, mime: input.mime || null, size_bytes: input.size || null, restricted: input.restricted,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/fichiers");
  return { ok: true };
}

export async function deleteSharedFile(id: string): Promise<R> {
  const s = await requireSession();
  const supabase = await createClient();
  const { data: f } = await supabase.from("shared_files").select("id, path, created_by").eq("id", id).maybeSingle<{ id: string; path: string; created_by: string | null }>();
  if (!f) return { ok: false, error: "Fichier introuvable." };
  if (!s.isAdmin && f.created_by !== s.employee.id) return { ok: false, error: "Seule la personne qui l'a ajouté peut le retirer." };
  const { error } = await supabase.from("shared_files").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  await createAdminClient().storage.from(SHARED_BUCKET).remove([f.path]);
  revalidatePath("/fichiers");
  return { ok: true };
}
