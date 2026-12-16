"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { pdfFirstPage, rid, shrinkImage } from "@/lib/client/files";
import { cn } from "@/lib/cn";
import { registerDesign, registerInspirations } from "./design-actions";

const BUCKET = "design-proofs";

/** Envoie des photos d'inspiration (20 max) et les enregistre. */
export async function uploadInspirationFiles(eventId: string, list: File[], setBusy: (s: string | null) => void = () => {}) {
  const supabase = createClient();
  const paths: string[] = [];
  const files = list.filter((f) => f.type.startsWith("image/")).slice(0, 20);
  for (const [i, f] of files.entries()) {
    setBusy(`Photo ${i + 1} sur ${files.length}…`);
    const body = await shrinkImage(f, 1800, 0.82);
    const path = `${eventId}/inspirations/${rid()}.${body.type === "image/jpeg" ? "jpg" : (f.name.split(".").pop() || "img").toLowerCase()}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: body.type || "image/jpeg" });
    if (error) throw new Error(`Envoi impossible : vérifiez le réseau et réessayez. (${error.message})`);
    paths.push(path);
  }
  if (paths.length) {
    const r = await registerInspirations(eventId, paths);
    if (!r.ok) throw new Error(r.error);
  }
}

/** Envoie un design (image ou PDF) d'un événement et l'enregistre. Utilisé par la fiche et par « Nouvel événement ». */
export async function uploadDesignFile(eventId: string, f: File, setBusy: (s: string | null) => void = () => {}) {
  const supabase = createClient();
  const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  if (!pdf && !f.type.startsWith("image/")) throw new Error("Image ou PDF uniquement.");
  if (f.size > 25 * 1024 * 1024) throw new Error("Fichier trop lourd (25 Mo max).");
  setBusy("Préparation…");
  const body = pdf ? f : await shrinkImage(f, 2600, 0.9);
  const jpg = !pdf && body.type === "image/jpeg";
  const ext = pdf ? "pdf" : jpg ? "jpg" : (f.name.split(".").pop() || "img").toLowerCase();
  const path = `${eventId}/${rid()}.${ext}`;
  let previewPath: string | null = null;
  if (pdf) {
    const prev = await pdfFirstPage(f);
    if (prev) {
      previewPath = `${eventId}/${rid()}-apercu.jpg`;
      setBusy("Envoi de l'aperçu…");
      const { error } = await supabase.storage.from(BUCKET).upload(previewPath, prev, { contentType: "image/jpeg" });
      if (error) previewPath = null;
    }
  }
  setBusy("Envoi du design…");
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: pdf ? "application/pdf" : body.type || "application/octet-stream" });
  if (error) throw new Error(`Envoi impossible : vérifiez le réseau et réessayez. (${error.message})`);
  const r = await registerDesign(eventId, path, previewPath, "Design");
  if (!r.ok) throw new Error(r.error);
}

/**
 * « Ajouter le design » (image ou PDF) et « Ajouter des inspirations » (plusieurs photos).
 * Le fichier part directement du téléphone vers le stockage (pas de limite de taille du serveur),
 * puis la fiche est mise à jour.
 */
export function DesignUpload({ eventId, kind, className, label }: { eventId: string; kind: "design" | "inspiration"; className?: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    setErr(null);
    try {
      if (kind === "design") {
        const files = Array.from(list).slice(0, 20);
        for (const [i, f] of files.entries()) {
          await uploadDesignFile(eventId, f, (b) => setBusy(b && files.length > 1 ? `${i + 1}/${files.length} · ${b}` : b));
        }
      } else {
        await uploadInspirationFiles(eventId, Array.from(list), setBusy);
      }
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Envoi impossible.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className={className}>
      <label className={cn("flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-paper px-4 py-2.5 text-[15px] font-bold text-ink ring-1 ring-line-strong transition hover:bg-sand-100 active:scale-[0.98]",
        busy && "pointer-events-none opacity-70")}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : kind === "design" ? <Upload className="h-5 w-5" /> : <ImagePlus className="h-5 w-5" />}
        {busy ?? label ?? (kind === "design" ? "Ajouter des fichiers (plusieurs possibles)" : "Ajouter des photos d'inspiration")}
        <input ref={input} type="file" className="sr-only" multiple
          accept={kind === "design" ? "image/*,application/pdf,.pdf" : "image/*"} onChange={(e) => onFiles(e.target.files)} />
      </label>
      {err && <p className="mt-2 rounded-lg bg-clay-100 px-3 py-2 text-sm font-semibold text-clay-700">{err}</p>}
    </div>
  );
}
