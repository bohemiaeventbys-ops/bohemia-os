"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";

export async function createTheme(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const name = str(fd, "name")?.slice(0, 80);
  if (!name) return { error: "Écrivez le nom du thème (ex. Teddy Bear)." };
  const supabase = await createClient();
  const { data: found } = await supabase.from("figurine_themes").select("id").ilike("name", name).maybeSingle();
  if (found) return { redirect: `/figurines/${found.id}` };
  const { data, error } = await supabase.from("figurine_themes").insert({ name: name.charAt(0).toUpperCase() + name.slice(1) }).select("id").single();
  if (error) return fail(error);
  revalidatePath("/figurines");
  return { redirect: `/figurines/${data.id}` };
}

/** Enregistre les photos déjà envoyées dans le dossier du thème */
export async function registerFigurines(themeId: string, paths: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSession();
  const ok = paths.filter((p) => p.startsWith(`${themeId}/`) && !p.includes(".."));
  if (!ok.length) return { ok: false, error: "Aucune photo." };
  const supabase = await createClient();
  const { error } = await supabase.from("figurine_photos").insert(ok.map((path) => ({ theme_id: themeId, path })));
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/figurines/${themeId}`);
  revalidatePath("/figurines");
  return { ok: true };
}

export async function deleteFigurine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const id = str(fd, "id");
  if (!id) return { error: "Photo introuvable." };
  const supabase = await createClient();
  const { data: ph } = await supabase.from("figurine_photos").select("id, path, theme_id, created_by").eq("id", id).maybeSingle();
  if (!ph) return { error: "Photo introuvable." };
  if (ph.created_by !== s.employee.id && !s.isAdmin) return { error: "Seule la personne qui l'a mise (ou la Direction) peut la retirer." };
  const { error } = await supabase.from("figurine_photos").delete().eq("id", id);
  if (error) return fail(error);
  try { await createAdminClient().storage.from("figurines").remove([ph.path as string]); } catch { /* fichier déjà parti */ }
  revalidatePath(`/figurines/${ph.theme_id}`);
  revalidatePath("/figurines");
  return { ok: "Photo retirée." };
}

export async function renameTheme(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const id = str(fd, "id"); const name = str(fd, "name")?.slice(0, 80);
  if (!id || !name) return { error: "Écrivez le nom." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("figurine_themes").update({ name }, { count: "exact" }).eq("id", id);
  if (error) return fail(error);
  if (!count) return { error: "Seule la personne qui l'a créé (ou la Direction) peut le renommer." };
  revalidatePath(`/figurines/${id}`);
  revalidatePath("/figurines");
  return { ok: "Renommé." };
}
