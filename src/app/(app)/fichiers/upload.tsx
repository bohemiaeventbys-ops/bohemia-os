"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { rid, shrinkImage } from "@/lib/client/files";
import { cn } from "@/lib/cn";
import { FILE_CATS, SHARED_BUCKET, type FileCat, type FileSection } from "@/lib/shared-files";
import { registerSharedFile } from "./actions";

/** Ajouter un ou plusieurs fichiers (PDF, images, gabarits…) : choisir la rubrique, puis le fichier. Envoi direct, 50 Mo max. */
export function SharedUpload({ section, canPrices }: { section: FileSection; canPrices: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [cat, setCat] = useState<FileCat>("catalogue");
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const cats = FILE_CATS.filter((c) => canPrices || c.key !== "prix");

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    setErr(null);
    const supabase = createClient();
    const restricted = canPrices && (priv || cat === "prix");
    try {
      const files = Array.from(list).slice(0, 20);
      for (const [i, f] of files.entries()) {
        setBusy(files.length > 1 ? `Fichier ${i + 1} sur ${files.length}…` : "Envoi…");
        if (f.size > 50 * 1024 * 1024) throw new Error(`« ${f.name} » est trop lourd (50 Mo max).`);
        const isPhoto = f.type.startsWith("image/") && f.type !== "image/gif" && f.type !== "image/svg+xml";
        const body = isPhoto ? await shrinkImage(f, 2600, 0.9) : f;
        const ext = isPhoto ? "jpg" : (f.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
        const mime = isPhoto ? "image/jpeg" : f.type || "application/octet-stream";
        const path = `${restricted ? "prive/" : ""}${section}/${rid()}.${ext}`;
        const { error } = await supabase.storage.from(SHARED_BUCKET).upload(path, body, { contentType: mime });
        if (error) throw new Error("Envoi impossible : vérifiez le réseau et réessayez.");
        const r = await registerSharedFile({ section, category: cat, title: f.name.replace(/\.[^.]+$/, ""), path, mime, size: body.size, restricted });
        if (!r.ok) throw new Error(r.error);
      }
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border-2 border-dashed border-plum-200 bg-plum-50/60 p-4">
      <p className="font-bold text-plum-700">Ajouter un fichier</p>
      <div className="flex flex-wrap gap-2">
        {cats.map((c) => (
          <button key={c.key} type="button" onClick={() => setCat(c.key)}
            className={cn("rounded-full px-4 py-2 text-sm font-semibold ring-2 transition", cat === c.key ? "bg-plum-600 text-white ring-plum-600" : "bg-paper text-ink ring-plum-200 hover:bg-plum-100")}>
            {c.emoji} {c.label}
          </button>
        ))}
      </div>
      {canPrices && cat !== "prix" && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} className="h-5 w-5" /> Contient des prix (visible seulement par vous et les personnes qui font les devis)</label>
      )}
      {canPrices && cat === "prix" && <p className="text-sm text-ink-500">🔒 Les fiches de prix sont visibles seulement par vous et les personnes qui font les devis.</p>}
      <input ref={input} type="file" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
      <button type="button" disabled={!!busy} onClick={() => input.current?.click()}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-plum-600 px-5 py-4 text-base font-bold text-white shadow-card hover:bg-plum-700 disabled:opacity-60">
        {busy ? <><Loader2 className="h-5 w-5 animate-spin" /> {busy}</> : <><Upload className="h-5 w-5" /> Choisir le fichier</>}
      </button>
      {err && <p className="text-sm font-semibold text-clay-700">{err}</p>}
    </div>
  );
}
