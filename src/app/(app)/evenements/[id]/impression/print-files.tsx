"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Trash2 } from "lucide-react";
import { deletePrintFile } from "./actions";

/** Aperçu des fichiers à imprimer : on touche pour ouvrir le fichier d'origine. */
export function PrintFiles({ eventId, files, canEdit }: { eventId: string; canEdit?: boolean; files: { id: string; name: string | null; url: string | null; preview: string | null }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {files.map((f) => (
        <div key={f.id} className="relative overflow-hidden rounded-xl bg-paper ring-1 ring-line">
          <a href={f.url ?? "#"} target="_blank" rel="noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {f.preview ? <img src={f.preview} alt="" loading="lazy" className="aspect-[4/3] w-full bg-sand-50 object-contain" />
              : <span className="flex aspect-[4/3] w-full items-center justify-center bg-sand-50 text-ink-300"><FileText className="h-10 w-10" /></span>}
            <span className="block truncate px-2 py-1.5 text-xs font-semibold">{f.name ?? "Fichier"}</span>
          </a>
          {canEdit && (
            <button type="button" disabled={!!busy} aria-label="Supprimer le fichier"
              onClick={async () => { if (!window.confirm("Supprimer ce fichier ?")) return; setBusy(f.id); await deletePrintFile(eventId, f.id); setBusy(null); router.refresh(); }}
              className="absolute end-1.5 top-1.5 rounded-full bg-paper/90 p-1.5 text-ink-400 shadow hover:text-clay-700">
              {busy === f.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
