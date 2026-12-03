"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { rid, shrinkImage } from "@/lib/client/files";
import { registerFigurines } from "../actions";

/** Gros bouton : choisir des photos (ou prendre en photo) → envoyées dans le dossier du thème */
export function FigurineUpload({ themeId, label = "Ajouter des photos" }: { themeId: string | null; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function send(list: FileList | null) {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith("image/")).slice(0, 40);
    if (!files.length) return;
    setErr(null);
    const supabase = createClient();
    const paths: string[] = [];
    try {
      for (const [i, f] of files.entries()) {
        setBusy(`Photo ${i + 1} sur ${files.length}…`);
        const body = await shrinkImage(f, 1800, 0.84);
        const path = `${themeId ?? "inbox"}/${rid()}.jpg`;
        const { error } = await supabase.storage.from("figurines").upload(path, body, { contentType: "image/jpeg" });
        if (error) throw new Error("Envoi impossible : vérifiez le réseau et réessayez.");
        paths.push(path);
      }
    } catch (e) { setErr(e instanceof Error ? e.message : "Envoi impossible."); }
    if (paths.length) {
      const r = await registerFigurines(themeId, paths);
      if (!r.ok) setErr(r.error);
      router.refresh();
    }
    setBusy(null);
  }
  return (
    <div>
      <label className="flex min-h-16 cursor-pointer items-center justify-center gap-3 rounded-2xl bg-rose-500 px-5 py-4 text-lg font-bold text-white shadow-card active:scale-[0.98]">
        {busy ? <><Loader2 className="h-6 w-6 animate-spin" /> {busy}</> : <><ImagePlus className="h-6 w-6" /> {label}</>}
        <input type="file" accept="image/*" multiple className="sr-only" disabled={!!busy} onChange={(e) => { void send(e.target.files); e.target.value = ""; }} />
      </label>
      {err && <p className="mt-2 rounded-xl bg-clay-50 px-3 py-2 font-semibold text-clay-700">{err}</p>}
    </div>
  );
}
