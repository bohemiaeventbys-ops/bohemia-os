import Link from "next/link";
import { Download, FileText, ImageIcon, Lock } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { FILE_CATS, FILE_SECTIONS, SHARED_BUCKET, fileSize, type FileSection, type SharedFile } from "@/lib/shared-files";
import { SharedUpload } from "./upload";
import { DeleteFile } from "./delete-button";

export const metadata = { title: "Fichiers" };

const TONE = {
  teal: { on: "bg-teal-600 text-white ring-teal-600", off: "bg-teal-50 text-teal-700 ring-teal-200", head: "bg-teal-100 text-teal-700" },
  rose: { on: "bg-rose-600 text-white ring-rose-600", off: "bg-rose-50 text-rose-700 ring-rose-200", head: "bg-rose-100 text-rose-700" },
} as const;

/** Fichiers partagés de l'équipe : deux espaces (Oh My Box, Bohemia), rangés par rubrique. */
export default async function FilesPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const section: FileSection = sp.s === "ohmybox" ? "ohmybox" : "bohemia";
  const canPrices = s.can("finance.view") || s.can("quotes.make");
  const supabase = await createClient();
  const { data } = await supabase.from("shared_files").select("*").order("created_at", { ascending: false });
  const all = (data ?? []) as SharedFile[];
  const files = all.filter((f) => f.section === section);
  const urls = await signedUrls(supabase, SHARED_BUCKET, files.map((f) => f.path), 3600 * 6);
  const sec = FILE_SECTIONS.find((x) => x.key === section)!;
  const tone = TONE[sec.tone];

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Fichiers" subtitle="Catalogues, fiches de prix, gabarits… tout ce que l'équipe partage." />
      <div className="mb-6 grid grid-cols-2 gap-3">
        {FILE_SECTIONS.map((x) => (
          <Link key={x.key} href={`/fichiers?s=${x.key}`}
            className={cn("rounded-2xl px-4 py-5 text-center text-lg font-bold ring-2 transition", x.key === section ? TONE[x.tone].on : TONE[x.tone].off)}>
            <span className="block text-3xl">{x.emoji}</span>{x.label}
            <span className="block text-sm font-medium opacity-80">{all.filter((f) => f.section === x.key).length} fichier(s)</span>
          </Link>
        ))}
      </div>

      <div className="space-y-5">
        {FILE_CATS.map((c) => {
          const list = files.filter((f) => f.category === c.key);
          if (!list.length) return null;
          return (
            <section key={c.key} className="overflow-hidden rounded-2xl border-2 border-line bg-paper">
              <h2 className={cn("px-4 py-2.5 text-base font-bold", tone.head)}>{c.emoji} {c.label} <span className="font-medium opacity-70">({list.length})</span></h2>
              <ul className="divide-y-2 divide-line">
                {list.map((f) => {
                  const url = urls.get(f.path);
                  const img = f.mime?.startsWith("image/");
                  return (
                    <li key={f.id} className="flex items-center gap-3 px-4 py-3 odd:bg-ivory/40">
                      {img && url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img loading="lazy" decoding="async" src={url} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover ring-1 ring-line" />
                      ) : (
                        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-plum-50 text-plum-700">{img ? <ImageIcon className="h-6 w-6" /> : <FileText className="h-6 w-6" />}</span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 font-semibold">{f.restricted && <Lock className="h-3.5 w-3.5 shrink-0 text-clay-600" />}<span className="truncate">{f.title}</span></span>
                        <span className="block text-xs text-ink-500">{[fileSize(f.size_bytes), formatDate(f.created_at.slice(0, 10))].filter(Boolean).join(" · ")}</span>
                      </span>
                      {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-plum-700"><Download className="h-4 w-4" /> Ouvrir</a>}
                      {(s.isAdmin || f.created_by === s.employee.id) && <DeleteFile id={f.id} />}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {files.length === 0 && <p className="rounded-2xl bg-ivory px-4 py-8 text-center text-ink-500">Aucun fichier dans « {sec.label} » pour l&apos;instant.</p>}
        <SharedUpload key={section} section={section} canPrices={canPrices} />
      </div>
    </div>
  );
}
