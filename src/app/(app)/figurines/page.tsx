import Link from "next/link";
import { Plus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { createTheme } from "./actions";

export const metadata = { title: "Figurines" };
export const dynamic = "force-dynamic";

const TILE = ["bg-rose-100", "bg-teal-100", "bg-ochre-100", "bg-mist-100", "bg-sage-100", "bg-plum-100"];

/** Figurines : un dossier par thème, avec les photos de ce qu'on a */
export default async function FigurinesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  await requireSession();
  const supabase = await createClient();
  const [{ data: th, error }, { data: ph }] = await Promise.all([
    supabase.from("figurine_themes").select("id, name").order("name"),
    supabase.from("figurine_photos").select("theme_id, path, created_at").order("created_at", { ascending: false }).limit(5000),
  ]);
  const q = (sp.q ?? "").trim().toLowerCase();
  const themes = ((th ?? []) as { id: string; name: string }[]).filter((t) => !q || t.name.toLowerCase().includes(q));
  const photos = (ph ?? []) as { theme_id: string; path: string }[];
  const cover = new Map<string, string>();
  const count = new Map<string, number>();
  for (const p of photos) { if (!cover.has(p.theme_id)) cover.set(p.theme_id, p.path); count.set(p.theme_id, (count.get(p.theme_id) ?? 0) + 1); }
  const urls = await signedUrls(supabase, "figurines", [...cover.values()]);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <h1 className="text-3xl font-bold tracking-tight">Figurines 🧸</h1>
      <p className="text-base text-ink-600">Un dossier par thème : touchez un thème pour voir ou ajouter les photos.</p>
      {error && <p className="rounded-2xl bg-clay-50 p-4 text-clay-700">La mise à jour s&apos;installe, réessayez dans quelques minutes.</p>}
      <details className="rounded-2xl bg-white shadow-card ring-2 ring-rose-300">
        <summary className="flex cursor-pointer list-none items-center justify-center gap-2 px-5 py-4 text-lg font-bold text-rose-700"><Plus className="h-5 w-5" /> Nouveau thème</summary>
        <ActionForm action={createTheme} className="flex gap-2 border-t border-rose-200 p-4">
          <Input name="name" required placeholder="Ex. Teddy Bear, Cirque, Licorne…" className="h-12 text-base" />
          <SubmitButton size="lg">Créer</SubmitButton>
        </ActionForm>
      </details>
      <form action="/figurines"><input name="q" defaultValue={sp.q ?? ""} placeholder="Chercher un thème…" className="field h-12 text-base" /></form>
      {themes.length === 0 ? <p className="rounded-2xl bg-paper p-6 text-center text-base text-ink-500 ring-1 ring-line">Aucun thème{q ? " trouvé" : " pour l'instant. Touchez « Nouveau thème »"}.</p> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {themes.map((t, i) => {
            const c = cover.get(t.id);
            return (
              <li key={t.id}>
                <Link href={`/figurines/${t.id}`} className="block overflow-hidden rounded-2xl bg-paper shadow-card ring-1 ring-line active:scale-[0.98]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {c && urls.get(c) ? <img src={urls.get(c)} alt="" className="aspect-square w-full object-cover" />
                    : <span className={`grid aspect-square w-full place-items-center text-5xl ${TILE[i % TILE.length]}`}>🧸</span>}
                  <span className="block px-3 py-2.5">
                    <span className="block truncate text-base font-bold">{t.name}</span>
                    <span className="block text-sm text-ink-500">{count.get(t.id) ?? 0} photo{(count.get(t.id) ?? 0) > 1 ? "s" : ""}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
