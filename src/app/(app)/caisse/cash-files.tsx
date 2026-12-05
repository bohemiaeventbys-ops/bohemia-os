"use client";

import { useRef, useState } from "react";
import { Camera, FileUp, Loader2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { shrinkImage, rid } from "@/lib/client/files";
import { ATTACH, CASH_BUCKET, type AttachmentKind } from "@/lib/caisse";

type Up = { key: string; name: string; mime: string; kind: AttachmentKind; path?: string; error?: string; preview?: string };

/**
 * Plusieurs pièces (photo prise au téléphone, PDF, images) envoyées tout de suite dans le stockage privé de la caisse.
 * Le formulaire reçoit la liste dans un champ caché « files_json ».
 */
export function CashFiles({ registerId, defaultKind = "ticket", kinds, lang = "fr", label, fixedKind }: {
  registerId: string; defaultKind?: AttachmentKind; kinds?: AttachmentKind[]; lang?: "fr" | "ar"; label?: string; fixedKind?: AttachmentKind;
}) {
  const [items, setItems] = useState<Up[]>([]);
  const cam = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const batch = useRef(rid());
  const busy = items.some((i) => !i.path && !i.error);
  const list = kinds ?? (Object.keys(ATTACH) as AttachmentKind[]);
  const ar = lang === "ar";

  async function add(files: FileList | null) {
    if (!files?.length) return;
    const supabase = createClient();
    for (const file of Array.from(files)) {
      const key = rid();
      const isImg = file.type.startsWith("image/");
      if (!isImg && file.type !== "application/pdf") {
        setItems((x) => [...x, { key, name: file.name, mime: file.type, kind: fixedKind ?? defaultKind, error: ar ? "صورة أو PDF فقط" : "Photo ou PDF seulement" }]);
        continue;
      }
      setItems((x) => [...x, { key, name: file.name, mime: file.type, kind: fixedKind ?? defaultKind, preview: isImg ? URL.createObjectURL(file) : undefined }]);
      try {
        const blob = isImg && file.type !== "image/heic" ? await shrinkImage(file, 2000, 0.85) : file;
        const mime = isImg && file.type !== "image/heic" ? "image/jpeg" : file.type;
        if (blob.size > 20 * 1024 * 1024) throw new Error(ar ? "الملف كبير جدا (20 ميغا)" : "Fichier trop lourd (20 Mo max)");
        const ext = mime === "application/pdf" ? "pdf" : mime === "image/heic" ? "heic" : "jpg";
        const path = `${registerId}/${batch.current}/${key}.${ext}`;
        const { error } = await supabase.storage.from(CASH_BUCKET).upload(path, blob, { contentType: mime });
        if (error) throw new Error(error.message);
        setItems((x) => x.map((i) => (i.key === key ? { ...i, path, mime } : i)));
      } catch (e) {
        setItems((x) => x.map((i) => (i.key === key ? { ...i, error: (e as Error).message } : i)));
      }
    }
    if (cam.current) cam.current.value = "";
    if (pick.current) pick.current.value = "";
  }

  const json = JSON.stringify(items.filter((i) => i.path).map((i) => ({ path: i.path, name: i.name, mime: i.mime, kind: fixedKind ?? i.kind })));
  return (
    <div className="space-y-3">
      {label && <p className="label">{label}</p>}
      <input type="hidden" name="files_json" value={json} />
      {/* Empêche l'envoi du formulaire tant qu'une pièce part encore */}
      {busy && <input aria-hidden tabIndex={-1} required value="" onChange={() => {}} className="sr-only" onInvalid={(e) => e.currentTarget.setCustomValidity(ar ? "انتظر انتهاء إرسال الوثائق" : "Attendez la fin de l'envoi des pièces")} />}
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex h-14 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-paper px-4 text-base font-semibold text-ink-600 hover:bg-sand-50 sm:flex-none">
          <Camera className="h-5 w-5 text-teal-600" /> {ar ? "التقط صورة" : "Prendre une photo"}
          <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => add(e.target.files)} />
        </label>
        <label className="inline-flex h-14 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-paper px-4 text-base font-semibold text-ink-600 hover:bg-sand-50 sm:flex-none">
          <FileUp className="h-5 w-5 text-plum-600" /> {ar ? "اختر ملفات" : "Choisir des fichiers"}
          <input ref={pick} type="file" multiple accept="image/*,application/pdf" className="sr-only" onChange={(e) => add(e.target.files)} />
        </label>
      </div>
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-3 rounded-xl bg-paper p-2 ring-1 ring-line">
              {i.preview
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={i.preview} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-sand-100 text-xs font-bold text-ink-500">PDF</span>}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{i.name}</p>
                {i.error ? <p className="text-xs text-clay-700">{i.error}</p>
                  : !i.path ? <p className="flex items-center gap-1 text-xs text-ink-400"><Loader2 className="h-3 w-3 animate-spin" />{ar ? "جاري الإرسال…" : "Envoi…"}</p>
                  : fixedKind ? <p className="text-xs text-sage-700">{ar ? ATTACH[fixedKind].ar : ATTACH[fixedKind].fr}</p>
                  : (
                    <select value={i.kind} onChange={(e) => setItems((x) => x.map((y) => (y.key === i.key ? { ...y, kind: e.target.value as AttachmentKind } : y)))}
                      className="mt-1 h-9 rounded-lg border border-line bg-paper px-2 text-sm">
                      {list.map((k) => <option key={k} value={k}>{ar ? ATTACH[k].ar : ATTACH[k].fr}</option>)}
                    </select>
                  )}
              </div>
              <button type="button" onClick={() => setItems((x) => x.filter((y) => y.key !== i.key))} className="rounded-full p-2 text-ink-400 hover:bg-sand-100" aria-label="Retirer">
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
