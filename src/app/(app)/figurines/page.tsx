import Link from "next/link";
import { Plus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { cn } from "@/lib/cn";
import { createTheme } from "./actions";
import { FigurineUpload } from "./[id]/upload";

export const metadata = { title: "Figurines" };
export const dynamic = "force-dynamic";

const KINDS = [
  { key: "theme", label: "Thèmes", emoji: "🧸", one: "thème", ex: "Ex. Lapin, Stitch, Dior…", on: "bg-rose-500 text-white" },
  { key: "prenom", label: "Prénoms", emoji: "🔤", one: "prénom", ex: "Ex. Lina", on: "bg-plum-600 text-white" },
  { key: "pancarte", label: "Pancartes stands", emoji: "🪧", one: "pancarte", ex: "Ex. Pop-corn", on: "bg-teal-600 text-white" },
] as const;
const TILE = ["bg-rose-100", "bg-teal-100", "bg-ochre-100", "bg-mist-100", "bg-sage-100", "bg-plum-100"];

/** Figurines, prénoms et pancartes : un dossier chacun, pour tout réutiliser */
export default async function FigurinesPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  const sp = await searchParams;
  await requireSession();
  const kind = KINDS.find((k) => k.key === sp.type) ?? KINDS[0];
  const supabase = await createClient();
  const [{ data: th, error }, { data: ph }, { count: inbox }] = await Promise.all([
    supabase.from("figurine_themes").select("id, name, kind").eq("kind", kind.key).order("name"),
    supabase.from("figurine_photos").select("theme_id, path, created_at").not("theme_id", "is", null).order("created_at", { ascending: false }).limit(5000),
    supabase.from("figurine_photos").select("id", { count: "exact", head: true }).is("theme_id", null),
  ]);
  const q = (sp.q ?? "").trim().toLowerCase();
  const themes = ((th ?? []) as { id: string; name: string }[]).filter((t) => !q || t.name.toLowerCase().includes(q));
  const photos = (ph ?? []) as { theme_id: string; path: string }[];
  const cover = new Map<string, string>();
  const count = new Map<string, number>();
  for (const p of photos) { if (!cover.has(p.theme_id)) cover.set(p.theme_id, p.path); count.set(p.theme_id, (count.get(p.theme_id) ?? 0) + 1); }
  const urls = await signedUrls(supabase, "figurines", themes.map((t) => cover.get(t.id)));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <h1 className="text-3xl font-bold tracking-tight">Figurines 🧸</h1>
      {error && <p className="rounded-2xl bg-clay-50 p-4 text-clay-700">La mise à jour s&apos;installe, réessayez dans quelques minutes.</p>}

      {/* Envoyer en vrac puis ranger */}
      <div className="rounded-3xl bg-white p-4 shadow-card ring-2 ring-rose-300">
        <p className="mb-2 text-base font-bold">📥 Photos en vrac : envoyez-les toutes, on les range après</p>
        <FigurineUpload themeId={null} label="Envoyer des photos en vrac" />
        {(inbox ?? 0) > 0 && (
          <Link href="/figurines/a-trier" className="mt-3 flex items-center justify-center gap-2 rounded-2xl bg-plum-600 px-5 py-4 text-lg font-bold text-white">
            🗂️ Ranger les photos ({inbox} à trier)
          </Link>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {KINDS.map((k) => (
          <Link key={k.key} href={`/figurines?type=${k.key}`} className={cn("flex min-h-14 items-center justify-center gap-2 rounded-2xl px-2 text-center text-base font-bold ring-1 ring-line", kind.key === k.key ? k.on : "bg-paper")}>
            <span className="text-xl">{k.emoji}</span>{k.label}
          </Link>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <form action="/figurines" className="flex-1"><input type="hidden" name="type" value={kind.key} /><input name="q" defaultValue={sp.q ?? ""} placeholder={`Chercher un ${kind.one}…`} className="field h-12 text-base" /></form>
        <details className="rounded-2xl bg-white ring-2 ring-rose-300 sm:w-80">
          <summary className="flex h-12 cursor-pointer list-none items-center justify-center gap-2 px-4 font-bold text-rose-700"><Plus className="h-5 w-5" /> Nouveau {kind.one}</summary>
          <ActionForm action={createTheme} className="flex gap-2 border-t border-rose-200 p-3">
            <input type="hidden" name="kind" value={kind.key} />
            <Input name="name" required placeholder={kind.ex} className="h-12 text-base" />
            <SubmitButton>Créer</SubmitButton>
          </ActionForm>
        </details>
      </div>

      {themes.length === 0 ? <p className="rounded-2xl bg-paper p-6 text-center text-base text-ink-500 ring-1 ring-line">Rien{q ? " trouvé" : " pour l'instant"}.</p> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {themes.map((t, i) => {
            const c = cover.get(t.id);
            return (
              <li key={t.id}>
                <Link href={`/figurines/${t.id}`} className="block overflow-hidden rounded-2xl bg-paper shadow-card ring-1 ring-line active:scale-[0.98]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {c && urls.get(c) ? <img src={urls.get(c)} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                    : <span className={`grid aspect-square w-full place-items-center text-5xl ${TILE[i % TILE.length]}`}>{kind.emoji}</span>}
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
