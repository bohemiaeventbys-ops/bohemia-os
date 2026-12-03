import Link from "next/link";
import { Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { deleteFigurine, fileFigurine } from "../actions";

export const metadata = { title: "Ranger les photos" };
export const dynamic = "force-dynamic";

const GROUPS = [
  { key: "theme", label: "🧸 Thème", btn: "bg-rose-100 text-rose-700 ring-rose-200" },
  { key: "pancarte", label: "🪧 Pancarte de stand", btn: "bg-teal-100 text-teal-700 ring-teal-200" },
  { key: "prenom", label: "🔤 Prénom", btn: "bg-plum-100 text-plum-700 ring-plum-200" },
] as const;

/** Une photo à la fois, en grand : on touche le bon dossier, la suivante arrive */
export default async function SortPage({ searchParams }: { searchParams: Promise<{ passer?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const skip = Math.max(0, Number(sp.passer) || 0);
  const supabase = await createClient();
  const [{ data: ph, count }, { data: th }] = await Promise.all([
    supabase.from("figurine_photos").select("id, path, created_by", { count: "exact" }).is("theme_id", null).order("created_at").range(skip, skip),
    supabase.from("figurine_themes").select("id, name, kind").order("name"),
  ]);
  const photo = ((ph ?? []) as { id: string; path: string; created_by: string | null }[])[0];
  const total = count ?? 0;
  const themes = (th ?? []) as { id: string; name: string; kind: string }[];
  const urls = photo ? await signedUrls(supabase, "figurines", [photo.path]) : new Map<string, string>();

  if (!photo) return (
    <div className="mx-auto max-w-3xl space-y-4 text-center">
      <h1 className="text-3xl font-bold">Tout est rangé 🎉</h1>
      <Link href="/figurines" className="inline-block rounded-2xl bg-rose-500 px-6 py-4 text-lg font-bold text-white">Retour aux figurines</Link>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Ranger les photos <span className="text-plum-700">({total} à trier)</span></h1>
        <Link href={`/figurines/a-trier?passer=${skip + 1 < total ? skip + 1 : 0}`} className="rounded-xl bg-paper px-4 py-2.5 font-bold ring-1 ring-line">Passer →</Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {urls.get(photo.path) && <img src={urls.get(photo.path)} alt="Photo à ranger" className="max-h-[60vh] w-full rounded-2xl bg-sand-50 object-contain ring-1 ring-line" />}
          {(photo.created_by === s.employee.id || s.isAdmin) && (
            <ActionForm action={deleteFigurine}><input type="hidden" name="id" value={photo.id} /><button className="flex items-center gap-1.5 text-sm font-semibold text-ink-500"><Trash2 className="h-4 w-4" /> Supprimer cette photo</button></ActionForm>
          )}
        </div>
        <div className="space-y-4">
          {GROUPS.map((g) => {
            const list = themes.filter((t) => t.kind === g.key);
            return (
              <section key={g.key} className="rounded-2xl bg-paper p-3 ring-1 ring-line">
                <p className="mb-2 text-base font-bold">{g.label}</p>
                <div className="flex flex-wrap gap-2">
                  {list.map((t) => (
                    <ActionForm key={t.id} action={fileFigurine}>
                      <input type="hidden" name="id" value={photo.id} /><input type="hidden" name="theme_id" value={t.id} />
                      <button className={`min-h-11 rounded-xl px-3 py-2 text-sm font-bold ring-1 active:scale-95 ${g.btn}`}>{t.name}</button>
                    </ActionForm>
                  ))}
                </div>
                <ActionForm action={fileFigurine} className="mt-2 flex gap-2">
                  <input type="hidden" name="id" value={photo.id} /><input type="hidden" name="kind" value={g.key} />
                  <Input name="new_name" required placeholder={g.key === "prenom" ? "Écrire le prénom (ex. Lina)" : "Nouveau nom…"} className="h-11" />
                  <SubmitButton>OK</SubmitButton>
                </ActionForm>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
