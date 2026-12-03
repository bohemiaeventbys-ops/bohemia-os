import Link from "next/link";
import { notFound } from "next/navigation";
import { Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { deleteFigurine, renameTheme } from "../actions";
import { FigurineUpload } from "./upload";

export const metadata = { title: "Figurines" };
export const dynamic = "force-dynamic";

type Photo = { id: string; path: string; caption: string | null; created_by: string | null };

export default async function ThemePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const [{ data: t }, { data: ph }] = await Promise.all([
    supabase.from("figurine_themes").select("id, name, created_by, kind").eq("id", id).maybeSingle(),
    supabase.from("figurine_photos").select("id, path, caption, created_by").eq("theme_id", id).order("created_at", { ascending: false }),
  ]);
  if (!t) notFound();
  const photos = (ph ?? []) as Photo[];
  const urls = await signedUrls(supabase, "figurines", photos.map((p) => p.path));
  const canRename = t.created_by === s.employee.id || s.isAdmin;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <Link href={`/figurines?type=${t.kind ?? "theme"}`} className="text-sm font-bold text-rose-700">← Retour</Link>
        <h1 className="text-3xl font-bold tracking-tight">{t.kind === "prenom" ? "🔤" : t.kind === "pancarte" ? "🪧" : "🧸"} {t.name}</h1>
        <p className="text-base text-ink-500">{photos.length} photo{photos.length > 1 ? "s" : ""} </p>
      </div>
      <FigurineUpload themeId={id} />
      {photos.length === 0 ? <p className="rounded-2xl bg-paper p-6 text-center text-base text-ink-500 ring-1 ring-line">Pas encore de photo. Touchez « Ajouter des photos ».</p> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p) => (
            <li key={p.id} className="overflow-hidden rounded-2xl bg-paper shadow-card ring-1 ring-line">
              {urls.get(p.path) && (
                // eslint-disable-next-line @next/next/no-img-element
                <a href={urls.get(p.path)} target="_blank" rel="noreferrer"><img src={urls.get(p.path)} alt={t.name} loading="lazy" className="aspect-square w-full object-cover" /></a>
              )}
              {(p.created_by === s.employee.id || s.isAdmin) && (
                <ActionForm action={deleteFigurine} className="border-t border-line">
                  <input type="hidden" name="id" value={p.id} />
                  <button className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-semibold text-ink-500"><Trash2 className="h-4 w-4" /> Retirer</button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
      {canRename && (
        <details className="rounded-2xl bg-paper ring-1 ring-line">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-plum-700">Renommer ce thème</summary>
          <ActionForm action={renameTheme} className="flex gap-2 border-t border-line p-4">
            <input type="hidden" name="id" value={id} />
            <Input name="name" defaultValue={t.name} className="h-12" />
            <SubmitButton>OK</SubmitButton>
          </ActionForm>
        </details>
      )}
    </div>
  );
}
