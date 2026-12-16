"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { rid, shrinkImage } from "@/lib/client/files";
import { cn } from "@/lib/cn";
import { registerSectionPhotos, removeSectionPhoto } from "./design-actions";

export const DESIGN_SECTIONS = [
  { key: "setup", label: "Set up", emoji: "🎪", box: "bg-mist-100 ring-mist-200", btn: "bg-mist-600" },
  { key: "welcome", label: "Welcome board", emoji: "🪧", box: "bg-rose-50 ring-rose-200", btn: "bg-rose-600" },
  { key: "autres", label: "Autres", emoji: "✨", box: "bg-sage-100 ring-sage-200", btn: "bg-sage-700" },
] as const;

export type SectionPhoto = { id: string; section: string; url: string | null };

export function SectionUpload({ eventId, section, btn }: { eventId: string; section: string; btn: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  async function onFiles(list: FileList | null) {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith("image/")).slice(0, 20);
    if (!files.length) return;
    setErr(null);
    try {
      const supabase = createClient();
      const paths: string[] = [];
      for (const [i, f] of files.entries()) {
        setBusy(`Photo ${i + 1} sur ${files.length}…`);
        const body = await shrinkImage(f, 2200, 0.88);
        const path = `${eventId}/rubriques/${section}-${rid()}.jpg`;
        const { error } = await supabase.storage.from("design-proofs").upload(path, body, { contentType: "image/jpeg" });
        if (error) throw new Error("Envoi impossible : vérifiez le réseau et réessayez.");
        paths.push(path);
      }
      const r = await registerSectionPhotos(eventId, section, paths);
      if (!r.ok) throw new Error(r.error);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Envoi impossible.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div className="print:hidden">
      <label className={cn("flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] font-bold text-white active:scale-[0.98]", btn, busy && "pointer-events-none opacity-70")}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
        {busy ?? "Ajouter des photos"}
        <input ref={input} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => onFiles(e.target.files)} />
      </label>
      {err && <p className="mt-2 rounded-lg bg-clay-100 px-3 py-2 text-sm font-semibold text-clay-700">{err}</p>}
    </div>
  );
}

export function RemovePhoto({ eventId, id }: { eventId: string; id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button type="button" disabled={pending} aria-label="Supprimer la photo"
      onClick={() => { if (confirm("Supprimer cette photo ?")) start(async () => { await removeSectionPhoto(eventId, id); router.refresh(); }); }}
      className="absolute end-1 top-1 grid print:hidden h-9 w-9 place-items-center rounded-full bg-clay-600 text-white shadow">
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
    </button>
  );
}

/** Trois cases sous le design : Set up, Welcome board, Autres, chacune avec ses photos. */
export function DesignSections({ eventId, photos, canEdit }: { eventId: string; photos: SectionPhoto[]; canEdit: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3 print:grid-cols-3">
      {DESIGN_SECTIONS.map((sec) => {
        const list = photos.filter((p) => p.section === sec.key);
        return (
          <div key={sec.key} className={cn("space-y-2 rounded-2xl p-3 ring-1", sec.box)}>
            <p className="text-lg font-bold">{sec.emoji} {sec.label}</p>
            {list.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {list.map((p) => (
                  <div key={p.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.url ? <a href={p.url} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" src={p.url} alt={sec.label} className="aspect-square w-full rounded-xl bg-white object-cover" /></a> : <div className="aspect-square rounded-xl bg-white" />}
                    {canEdit && <RemovePhoto eventId={eventId} id={p.id} />}
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-ink-500">Pas encore de photo.</p>}
            {canEdit && <SectionUpload eventId={eventId} section={sec.key} btn={sec.btn} />}
          </div>
        );
      })}
    </div>
  );
}
