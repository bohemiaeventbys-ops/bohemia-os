"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, Loader2, Trash2 } from "lucide-react";
import { shrinkImage } from "@/lib/client/files";
import { markField, removeInstallPhoto, sendFieldDoc } from "../../terrain/actions";
import { STAGES, type Stage } from "@/lib/event-stage";

export interface InstallPhoto { id: string; url: string | null; by: string | null; mine: boolean }

export function InstallCard({ eventId, stage, installedAt, installedBy, photos, canAct, canManage }: {
  eventId: string; stage: Stage; installedAt: string | null; installedBy: string | null; photos: InstallPhoto[]; canAct: boolean; canManage: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    let ok = 0;
    for (let i = 0; i < list.length; i++) {
      setBusy(`Envoi ${i + 1} / ${list.length}…`);
      try {
        const blob = await shrinkImage(list[i], 1600, 0.82);
        const fd = new FormData();
        fd.set("event_id", eventId);
        fd.set("kind", "photo_installation");
        fd.set("uid", crypto.randomUUID());
        fd.set("file", new File([blob], "photo.jpg", { type: "image/jpeg" }));
        const r = await sendFieldDoc(fd);
        if (r.ok) ok++;
      } catch { /* on continue avec les suivantes */ }
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    setMsg(ok === list.length ? { ok: true, text: `✅ ${ok} photo(s) ajoutée(s)` } : { ok: false, text: `${ok} / ${list.length} envoyée(s). Réessayez pour les autres.` });
    router.refresh();
  };

  const setStage = (k: Stage) => start(async () => {
    const r = k === "creation" ? await markField(eventId, "creation", true)
      : k === "livraison" ? await markField(eventId, "livre", true)
      : await markField(eventId, k === "installe" ? "installe" : "desinstalle", true);
    setMsg(r.ok ? null : { ok: false, text: "Impossible. Réessayez." });
    router.refresh();
  });
  const mark = (v: boolean) => start(async () => {
    const r = await markField(eventId, "installe", v);
    setMsg(r.ok ? null : { ok: false, text: "Impossible. Réessayez." });
    router.refresh();
  });

  return (
    <div className="space-y-4 p-5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STAGES.map((st, i) => {
          const cur = STAGES.findIndex((x) => x.key === stage);
          const reached = i <= cur;
          return (
            <button key={st.key} type="button" disabled={!canAct || pending || st.key === stage} onClick={() => setStage(st.key)}
              className={`min-h-14 rounded-2xl px-2 py-2 text-sm font-bold ring-2 transition ${st.key === stage ? `${st.cls} ring-transparent shadow-card` : reached ? "bg-sage-50 text-sage-700 ring-sage-200" : "bg-paper text-ink-500 ring-line"}`}>
              {st.emoji} {st.label}
            </button>
          );
        })}
      </div>
      {installedAt ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-sage-100 px-4 text-lg font-bold text-sage-700">
            <CheckCircle2 className="h-6 w-6" /> Installé{installedBy ? ` par ${installedBy}` : ""} · {new Date(installedAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" })}
          </p>
          {canAct && <button type="button" disabled={pending} onClick={() => mark(false)} className="h-14 rounded-2xl bg-paper px-4 text-sm font-semibold text-ink-500 ring-1 ring-line">Annuler</button>}
        </div>
      ) : canAct ? (
        <button type="button" disabled={pending} onClick={() => mark(true)} className="flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl bg-sage-600 px-4 text-xl font-bold text-white shadow-card active:scale-[0.98] disabled:opacity-60">
          {pending ? <Loader2 className="h-7 w-7 animate-spin" /> : <CheckCircle2 className="h-7 w-7" />} C&apos;est installé
        </button>
      ) : <p className="rounded-2xl bg-sand-50 px-4 py-3 font-bold text-ink-500">Pas encore installé</p>}

      {canAct && (
        <>
          <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
          <button type="button" disabled={!!busy} onClick={() => input.current?.click()} className="flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl bg-teal-600 px-4 text-xl font-bold text-white shadow-card active:scale-[0.98] disabled:opacity-60">
            {busy ? <><Loader2 className="h-7 w-7 animate-spin" /> {busy}</> : <><Camera className="h-7 w-7" /> Ajouter les photos</>}
          </button>
        </>
      )}
      {msg && <p className={`rounded-xl px-4 py-2.5 font-bold ${msg.ok ? "bg-sage-100 text-sage-700" : "bg-clay-100 text-clay-700"}`}>{msg.text}</p>}

      {photos.length > 0 ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p) => (
            <div key={p.id} className="relative overflow-hidden rounded-xl ring-2 ring-teal-200">
              {p.url && (
                <a href={p.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="Installation" className="aspect-square w-full object-cover" loading="lazy" />
                </a>
              )}
              {p.by && <span className="absolute bottom-1 left-1 rounded-full bg-ink/70 px-2 py-0.5 text-xs font-semibold text-white">{p.by}</span>}
              {(p.mine || canManage) && (
                <button type="button" aria-label="Supprimer" onClick={async () => { if (confirm("Supprimer cette photo ?")) { await removeInstallPhoto(p.id); router.refresh(); } }}
                  className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full bg-clay-600 text-white shadow">
                  <Trash2 className="h-5 w-5" />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : <p className="text-sm text-ink-400">Aucune photo pour l&apos;instant.</p>}
    </div>
  );
}
