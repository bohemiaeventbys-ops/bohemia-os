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
  const kind = ["theme", "prenom", "pancarte"].includes(str(fd, "kind") ?? "") ? str(fd, "kind")! : "theme";
  const { data: found } = await supabase.from("figurine_themes").select("id").eq("kind", kind).ilike("name", name).maybeSingle();
  if (found) return { redirect: `/figurines/${found.id}` };
  const { data, error } = await supabase.from("figurine_themes").insert({ kind, name: name.charAt(0).toUpperCase() + name.slice(1) }).select("id").single();
  if (error) return fail(error);
  revalidatePath("/figurines");
  return { redirect: `/figurines/${data.id}` };
}

/** Enregistre les photos déjà envoyées dans le dossier du thème */
export async function registerFigurines(themeId: string | null, paths: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSession();
  const ok = paths.filter((p) => p.startsWith(`${themeId ?? "inbox"}/`) && !p.includes(".."));
  if (!ok.length) return { ok: false, error: "Aucune photo." };
  const supabase = await createClient();
  const { error } = await supabase.from("figurine_photos").insert(ok.map((path) => ({ theme_id: themeId, path })));
  if (error) return { ok: false, error: error.message };
  if (themeId) revalidatePath(`/figurines/${themeId}`);
  revalidatePath("/figurines");
  revalidatePath("/figurines/a-trier");
  return { ok: true };
}

/** Ranger une photo « À trier » dans un dossier (existant, ou nouveau prénom / thème / pancarte) */
export async function fileFigurine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const id = str(fd, "id");
  if (!id) return { error: "Photo introuvable." };
  const supabase = await createClient();
  let theme = str(fd, "theme_id");
  const newName = str(fd, "new_name")?.slice(0, 80);
  const kind = ["theme", "prenom", "pancarte"].includes(str(fd, "kind") ?? "") ? str(fd, "kind")! : "prenom";
  if (!theme && newName) {
    const { data: found } = await supabase.from("figurine_themes").select("id").eq("kind", kind).ilike("name", newName).maybeSingle();
    if (found) theme = found.id as string;
    else {
      const { data, error } = await supabase.from("figurine_themes").insert({ kind, name: newName.charAt(0).toUpperCase() + newName.slice(1) }).select("id").single();
      if (error) return fail(error);
      theme = data.id as string;
    }
  }
  if (!theme) return { error: "Choisissez un dossier." };
  const { error } = await supabase.from("figurine_photos").update({ theme_id: theme }).eq("id", id);
  if (error) return fail(error);
  revalidatePath("/figurines/a-trier");
  revalidatePath("/figurines");
  revalidatePath(`/figurines/${theme}`);
  return { ok: "Rangée ✓" };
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
  if (ph.theme_id) revalidatePath(`/figurines/${ph.theme_id}`);
  revalidatePath("/figurines");
  revalidatePath("/figurines/a-trier");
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
