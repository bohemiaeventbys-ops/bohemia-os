"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { PhotoCarousel } from "@/components/ui/photo-carousel";
import { chargeAll, chargeLine, setEtat, unloadLine, type Etat } from "./actions";
import { MAG, type MagKey } from "./texts";

export type MagLine = {
  id: string; qty: number; status: "reserve" | "prepare" | "charge" | "retourne";
  etat: Etat | null; reparer: boolean; peindre: boolean;
  name: string; code: string | null; place: string | null; photos: string[];
  color: string | null; finish: string | null; note: string | null; by: string | null;
};

const ETATS: { k: Etat; icon: string; on: string; off: string }[] = [
  { k: "bon", icon: "✅", on: "bg-sage-600 text-white ring-sage-700", off: "bg-sage-50 text-sage-700 ring-sage-200" },
  { k: "mauvais", icon: "⚠️", on: "bg-clay-600 text-white ring-clay-700", off: "bg-clay-50 text-clay-700 ring-clay-200" },
  { k: "inexistant", icon: "❌", on: "bg-rose-600 text-white ring-rose-700", off: "bg-rose-50 text-rose-700 ring-rose-200" },
  { k: "indispo", icon: "🚫", on: "bg-plum-600 text-white ring-plum-700", off: "bg-plum-50 text-plum-700 ring-plum-200" },
];

export function MagasinBoard({ eventId, lines: init, lang, canAct }: { eventId: string; lines: MagLine[]; lang: "fr" | "ar"; canAct: boolean }) {
  const t = (k: MagKey) => MAG[k][lang === "ar" ? 1 : 0];
  const [lines, setLines] = useState(init);
  const [zoom, setZoom] = useState<MagLine | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const patch = (id: string, p: Partial<MagLine>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const run = (fn: () => Promise<{ error?: string } | null>, undo?: () => void) =>
    start(async () => {
      setErr(null);
      const r = await fn();
      if (r?.error) { setErr(r.error); undo?.(); }
      router.refresh();
    });

  const pickEtat = (l: MagLine, k: Etat) => {
    const next = l.etat === k ? null : k;
    const before = { etat: l.etat };
    patch(l.id, { etat: next });
    run(() => setEtat(eventId, l.id, next, l.reparer, l.peindre), () => patch(l.id, before));
  };
  const toggle = (l: MagLine, what: "reparer" | "peindre") => {
    const r = what === "reparer" ? !l.reparer : l.reparer;
    const p = what === "peindre" ? !l.peindre : l.peindre;
    patch(l.id, { reparer: r, peindre: p });
    run(() => setEtat(eventId, l.id, l.etat, r, p), () => patch(l.id, { reparer: l.reparer, peindre: l.peindre }));
  };

  const count = {
    checked: lines.filter((l) => l.etat).length,
    problems: lines.filter((l) => l.etat && l.etat !== "bon").length,
    loaded: lines.filter((l) => l.status === "charge").length,
    back: lines.filter((l) => l.status === "retourne").length,
  };
  const unchecked = lines.filter((l) => !l.etat);
  const toLoad = lines.filter((l) => (l.status === "reserve" || l.status === "prepare") && l.etat !== "inexistant" && l.etat !== "indispo");

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat n={lines.length} label={t("articles")} cls="bg-mist-50 text-mist-700" />
        <Stat n={count.checked} label={t("checked")} cls="bg-sage-50 text-sage-700" />
        <Stat n={count.problems} label={t("problems")} cls="bg-clay-50 text-clay-700" />
        <Stat n={count.loaded + count.back} label={t("loaded")} cls="bg-teal-50 text-teal-700" />
      </div>

      {canAct && (unchecked.length > 0 || toLoad.length > 0) && (
        <div className="mb-4 flex flex-wrap gap-2 print:hidden">
          {unchecked.length > 0 && (
            <button type="button" disabled={pending} onClick={() => {
              const ids = unchecked.map((l) => l.id);
              setLines((ls) => ls.map((l) => (ids.includes(l.id) ? { ...l, etat: "bon" } : l)));
              run(async () => {
                for (const l of unchecked) { const r = await setEtat(eventId, l.id, "bon", l.reparer, l.peindre); if (r?.error) return r; }
                return null;
              });
            }} className="min-h-14 flex-1 rounded-2xl bg-sage-600 px-4 text-[16px] font-bold text-white shadow-card disabled:opacity-60">
              ✅ {t("allGood")} ({unchecked.length})
            </button>
          )}
          {toLoad.length > 0 && (
            <button type="button" disabled={pending} onClick={() => {
              const ids = toLoad.map((l) => l.id);
              setLines((ls) => ls.map((l) => (ids.includes(l.id) ? { ...l, status: "charge" } : l)));
              run(() => chargeAll(eventId));
            }} className="min-h-14 flex-1 rounded-2xl bg-teal-600 px-4 text-[16px] font-bold text-white shadow-card disabled:opacity-60">
              🚚 {t("chargeAll")} ({toLoad.length})
            </button>
          )}
        </div>
      )}

      {err && <p role="alert" className="mb-4 rounded-xl bg-clay-100 px-4 py-3 font-semibold text-clay-700">{err}</p>}
      {pending && <p className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white shadow-lg print:hidden">{t("saving")}</p>}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {lines.map((l) => (
          <article key={l.id} className={cn("card overflow-hidden ring-2",
            l.etat === "bon" ? "ring-sage-300" : l.etat ? "ring-clay-300" : "ring-transparent")}>
            <button type="button" onClick={() => setZoom(l)} className="relative block aspect-square w-full bg-white">
              {l.photos[0]
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={l.photos[0]} alt={l.name} loading="lazy" decoding="async" className="h-full w-full object-contain" />
                : <span className="flex h-full w-full items-center justify-center text-6xl">📦</span>}
              <span className="absolute end-2 top-2 rounded-2xl bg-ink/85 px-3 py-1.5 font-display text-2xl font-bold text-white tabular-nums sm:text-3xl">× {l.qty}</span>
              {l.photos.length > 1 && <span className="absolute bottom-2 start-2 rounded-full bg-white/90 px-2 py-0.5 text-xs font-bold">📷 {l.photos.length}</span>}
              {l.status === "charge" && <span className="absolute start-2 top-2 rounded-full bg-teal-600 px-3 py-1 text-sm font-bold text-white">🚚 {t("isLoaded")}</span>}
              {l.status === "retourne" && <span className="absolute start-2 top-2 rounded-full bg-sage-600 px-3 py-1 text-sm font-bold text-white">🏠 {t("isBack")}</span>}
            </button>

            <div className="space-y-3 p-3 sm:p-4">
              <div>
                <p className="text-base font-bold leading-snug sm:text-lg">{l.name}</p>
                <p className="text-xs text-ink-500 sm:text-sm">
                  {l.code && <span className="me-2 font-semibold">{l.code}</span>}
                  {l.place && <span>{t("place")} : {l.place}</span>}
                </p>
                {(l.color || l.finish) && <p className="mt-1 text-sm font-semibold text-plum-700">{l.color ? `${t("color")} : ${l.color}` : ""}{l.color && l.finish ? " · " : ""}{l.finish ? `${t("finish")} : ${l.finish}` : ""}</p>}
                {l.note && <p className="text-sm text-ink-500">« {l.note} »</p>}
              </div>

              {canAct && l.status !== "retourne" && (
                <button type="button" disabled={pending || l.status === "charge"} onClick={() => {
                  patch(l.id, { status: "charge", etat: l.etat ?? "bon" });
                  run(async () => {
                    if (!l.etat) { const r = await setEtat(eventId, l.id, "bon", l.reparer, l.peindre); if (r?.error) return r; }
                    return chargeLine(eventId, l.id);
                  }, () => patch(l.id, { status: l.status, etat: l.etat }));
                }} className={cn("flex min-h-16 w-full items-center justify-center rounded-2xl px-2 text-[18px] font-bold shadow-card print:hidden",
                  l.status === "charge" ? "bg-sage-100 text-sage-700" : "bg-sage-600 text-white")}>
                  {l.status === "charge" ? `✅ ${t("isLoaded")}` : `✅ ${t("valider")}`}
                </button>
              )}
              {l.status === "retourne" && <p className="rounded-2xl bg-sage-50 px-3 py-3 text-center font-bold text-sage-700">🏠 {t("isBack")}</p>}

              <details className="group print:hidden">
                <summary className="cursor-pointer list-none rounded-xl bg-sand-100 px-3 py-2.5 text-center text-sm font-bold text-ink-600">
                  {l.etat && l.etat !== "bon" ? `${ETATS.find((e) => e.k === l.etat)?.icon} ${t(l.etat)}` : l.reparer || l.peindre ? `🔧 ${t("probleme")}` : `⚠️ ${t("probleme")}`}
                </summary>
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    {ETATS.map((e) => (
                      <button key={e.k} type="button" disabled={!canAct} onClick={() => pickEtat(l, e.k)} aria-pressed={l.etat === e.k}
                        className={cn("min-h-12 rounded-2xl px-2 text-[14px] font-bold ring-2 transition disabled:opacity-70", l.etat === e.k ? e.on : e.off)}>
                        {e.icon} {t(e.k)}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={!canAct} onClick={() => toggle(l, "reparer")} aria-pressed={l.reparer}
                      className={cn("min-h-12 rounded-2xl px-2 text-[14px] font-bold ring-2", l.reparer ? "bg-mist-600 text-white ring-mist-700" : "bg-mist-50 text-mist-700 ring-mist-200")}>
                      🔧 {t("reparer")}
                    </button>
                    <button type="button" disabled={!canAct} onClick={() => toggle(l, "peindre")} aria-pressed={l.peindre}
                      className={cn("min-h-12 rounded-2xl px-2 text-[14px] font-bold ring-2", l.peindre ? "bg-ochre-600 text-white ring-ochre-700" : "bg-ochre-50 text-ochre-700 ring-ochre-200")}>
                      🎨 {t("peindre")}
                    </button>
                  </div>
                  {canAct && l.status === "charge" && (
                    <button type="button" disabled={pending} onClick={() => {
                      if (!window.confirm(t("confirmUnload"))) return;
                      patch(l.id, { status: "retourne" });
                      run(() => unloadLine(eventId, l.id), () => patch(l.id, { status: l.status }));
                    }} className="min-h-12 w-full rounded-2xl bg-rose-600 px-2 text-[15px] font-bold text-white shadow-card">
                      📦 {t("decharger")}
                    </button>
                  )}
                </div>
              </details>
              {l.by && <p className="text-xs text-ink-400">{l.by}</p>}
            </div>
          </article>
        ))}
      </div>

      {zoom && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3" onClick={() => setZoom(null)}>
          <div className="mb-2 flex items-center gap-3 text-white">
            <p className="flex-1 text-lg font-bold">{zoom.name} · × {zoom.qty}</p>
            <button type="button" aria-label={t("close")} className="rounded-full bg-white/20 p-3"><X className="h-6 w-6" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-2xl" onClick={(e) => e.stopPropagation()}>
            {zoom.photos.length > 1
              ? <PhotoCarousel urls={zoom.photos} alt={zoom.name} />
              // eslint-disable-next-line @next/next/no-img-element
              : zoom.photos[0] ? <img src={zoom.photos[0]} alt={zoom.name} className="h-full w-full bg-white object-contain" /> : <span className="flex h-full items-center justify-center text-8xl">📦</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ n, label, cls }: { n: number; label: string; cls: string }) {
  return (
    <div className={cn("rounded-2xl px-4 py-3", cls)}>
      <p className="font-display text-3xl font-bold leading-none tabular-nums">{n}</p>
      <p className="text-sm font-semibold">{label}</p>
    </div>
  );
}
