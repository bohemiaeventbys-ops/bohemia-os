"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, CloudOff, Delete, LogIn, LogOut, PauseCircle, PlayCircle, Search, Wifi } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMinutes, TZ } from "@/lib/dates";
import type { PunchKind } from "@/lib/types";
import { kioskPunch, kioskPunchOffline, kioskRefresh, kioskUndo, type PunchResult } from "./actions";

export interface KioskEmployee {
  id: string;
  first_name: string;
  last_name: string;
  department: string | null;
  last_kind: PunchKind | null;
  has_pin: boolean;
  photo_url: string | null;
}

const STATUS_TEXT: Record<string, string> = {
  a_l_heure: "À l'heure",
  en_retard: "En retard",
  sortie_autorisee: "Sortie autorisée",
  journee_terminee: "Journée terminée",
};
// Une couleur par action : on reconnaît le bon bouton sans lire.
const MOTIFS: { key: string; label: string }[] = [
  { key: "pause", label: "🍽️ Pause déjeuner (1 h)" },
  { key: "achat", label: "🛒 Sortie pour achat" },
  { key: "deplacement", label: "🚗 Déplacement" },
  { key: "visite_client", label: "🤝 Visite client" },
  { key: "autre", label: "📝 Autre" },
];
// Le bouton principal (terracotta) correspond à l'état de la personne ; la sortie reste un bouton secondaire.
const ACTIONS: { kind: PunchKind; label: string; done: string; icon: typeof LogIn; allowed: (last: PunchKind | null) => boolean; primary: boolean }[] = [
  { kind: "arrivee", label: "Pointer mon arrivée", done: "Arrivée enregistrée", icon: LogIn, allowed: (l) => l === null, primary: true },
  { kind: "retour", label: "Pointer mon retour", done: "Retour enregistré", icon: PlayCircle, allowed: (l) => l === "sortie", primary: true },
  { kind: "depart", label: "Pointer mon départ", done: "Départ enregistré", icon: LogOut, allowed: (l) => l === "arrivee" || l === "retour", primary: true },
  { kind: "sortie", label: "Sortie (pause, achat…)", done: "Sortie enregistrée", icon: PauseCircle, allowed: (l) => l === "arrivee" || l === "retour", primary: false },
];

/** Pointages faits sans réseau : gardés sur ce kiosque, envoyés dès que le réseau revient. */
type Queued = { id: string; employeeId: string; name: string; pin: string; kind: PunchKind; motif?: string; at: string };
const QKEY = "bo-kiosque-attente";
const readQ = (): Queued[] => { try { return JSON.parse(localStorage.getItem(QKEY) ?? "[]"); } catch { return []; } };
const writeQ = (q: Queued[]) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch { /* plein */ } };

function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function KioskApp({ initialEmployees, lang = "fr" }: { initialEmployees: KioskEmployee[]; lang?: "fr" | "ar" }) {
  const t = (fr: string, ar: string) => (lang === "ar" ? ar : fr);
  const AR: Record<string, string> = { "Pointer mon arrivée": "سجّل الدخول ديالي", "Pointer mon retour": "سجّل الرجوع ديالي", "Pointer mon départ": "سجّل المغادرة ديالي", "Arrivée enregistrée": "تسجل الدخول", "Retour enregistré": "تسجل الرجوع", "Départ enregistré": "تسجلات المغادرة", "Sortie enregistrée": "تسجل الخروج" };
  const tr = (fr?: string) => (fr && lang === "ar" ? AR[fr] ?? fr : fr ?? "");
  const now = useClock();
  const [employees, setEmployees] = useState(initialEmployees);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<KioskEmployee | null>(null);
  const [pin, setPin] = useState("");
  const [result, setResult] = useState<PunchResult | null>(null);
  const [pending, startTransition] = useTransition();

  const [askMotif, setAskMotif] = useState(false);
  const online = useOnline();
  const [queue, setQueue] = useState<Queued[]>([]);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  useEffect(() => { setQueue(readQ()); }, []);

  // Envoi des pointages en attente : au retour du réseau et toutes les 30 s
  const syncing = useRef(false);
  const sync = useCallback(async () => {
    if (syncing.current || !navigator.onLine) return;
    const pending = readQ();
    if (!pending.length) return;
    syncing.current = true;
    try {
      for (const item of pending) {
        let r: (PunchResult & { retry?: boolean }) | null = null;
        try { r = await kioskPunchOffline(item.employeeId, item.pin, item.kind, item.at, item.motif); } catch { r = null; }
        if (!r || r.retry) break; // toujours pas de réseau : on réessaiera
        if (!r.ok) setSyncErrors((e) => [...e, `${item.name} · ${item.kind === "arrivee" ? "arrivée" : item.kind === "depart" ? "départ" : item.kind} de ${new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(item.at))} : ${r.error ?? "refusé"}`]);
        const left = readQ().filter((x) => x.id !== item.id);
        writeQ(left);
        setQueue(left);
      }
    } finally { syncing.current = false; }
  }, []);
  useEffect(() => {
    sync();
    const t = setInterval(sync, 30000);
    window.addEventListener("online", sync);
    return () => { clearInterval(t); window.removeEventListener("online", sync); };
  }, [sync]);
  const [undoMsg, setUndoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const reset = useCallback(() => {
    setAskMotif(false);
    setUndoMsg(null);
    setSelected(null);
    setPin("");
    setResult(null);
    setQuery("");
  }, []);

  // retour automatique à l'accueil (inactivité / après pointage)
  useEffect(() => {
    if (!selected && !result) return;
    const delay = result?.ok ? 12000 : 30000;
    const t = setTimeout(reset, delay);
    return () => clearTimeout(t);
  }, [selected, result, pin, reset]);

  // rafraîchit l'état des pointages toutes les minutes
  useEffect(() => {
    const t = setInterval(async () => {
      const fresh = await kioskRefresh();
      if (fresh) setEmployees((prev) => prev.map((e) => ({ ...e, last_kind: fresh.find((f) => f.id === e.id)?.last_kind ?? null })));
    }, 60000);
    return () => clearInterval(t);
  }, []);

  // saisie clavier du PIN
  useEffect(() => {
    if (!selected || result) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) setPin((p) => (p.length < 6 ? p + e.key : p));
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
      else if (e.key === "Escape") reset();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, result, reset]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? employees.filter((e) => `${e.first_name} ${e.last_name}`.toLowerCase().includes(q)) : employees;
  }, [employees, query]);

  // Erreur de bouton : annule le dernier pointage (5 min max), puis on rechoisit le bon bouton.
  function undo() {
    if (!selected) return;
    startTransition(async () => {
      const r = await kioskUndo(selected.id, pin);
      if (!r.ok) { setResult(null); setUndoMsg({ ok: false, text: r.error ?? "Erreur" }); return; }
      const last = r.last_kind ?? null;
      setEmployees((prev) => prev.map((e) => (e.id === selected.id ? { ...e, last_kind: last } : e)));
      setSelected({ ...selected, last_kind: last });
      setResult(null);
      setUndoMsg({ ok: true, text: "Pointage annulé. Choisissez le bon bouton." });
    });
  }

  function punch(kind: PunchKind, motif?: string) {
    if (!selected) return;
    setUndoMsg(null);
    if (kind === "sortie" && !motif) { setAskMotif(true); return; }
    setAskMotif(false);
    const keepOffline = () => {
      const item: Queued = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, employeeId: selected.id, name: selected.first_name, pin, kind, motif, at: new Date().toISOString() };
      const q = [...readQ(), item];
      writeQ(q);
      setQueue(q);
      setEmployees((prev) => prev.map((e) => (e.id === selected.id ? { ...e, last_kind: kind } : e)));
      setResult({ ok: true, kind, at: item.at, employee: `${selected.first_name} ${selected.last_name}`, offline: true } as PunchResult);
    };
    if (!navigator.onLine) { keepOffline(); return; }
    startTransition(async () => {
      let r: PunchResult;
      try { r = await kioskPunch(selected.id, pin, kind, motif); } catch { keepOffline(); return; }
      setResult(r);
      if (r.ok) {
        setEmployees((prev) => prev.map((e) => (e.id === selected.id ? { ...e, last_kind: kind } : e)));
      } else {
        setPin("");
      }
    });
  }

  const time = now ? new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now) : "";
  const dateRaw = now ? new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now) : "";
  const date = dateRaw.charAt(0).toUpperCase() + dateRaw.slice(1);
  const hm = (iso?: string) => (iso ? new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "");
  const mainAction = selected ? ACTIONS.find((a) => a.primary && a.allowed(selected.last_kind)) : undefined;
  const canExit = selected ? ACTIONS.find((a) => a.kind === "sortie")!.allowed(selected.last_kind) : false;

  return (
    <div className="flex min-h-screen select-none flex-col bg-ivory">
      <header className="flex flex-wrap items-center justify-between gap-4 bg-charcoal px-6 py-5 text-ivory sm:px-12">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-[0.16em]">BOHEMIA</span>
            <span className="text-xs font-semibold uppercase tracking-[0.3em] text-brass">{t("Pointage", "الحضور")}</span>
          </div>
          <p className={cn("mt-2 inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold", online ? "bg-white/10 text-ivory" : "bg-clay-600 text-white")} role="status">
            {online ? <Wifi className="h-4 w-4" aria-hidden /> : <CloudOff className="h-4 w-4" aria-hidden />}
            {online ? t("Connecté", "متصل") : t("Hors connexion : les pointages sont gardés sur ce kiosque", "بلا أنترنيت: التسجيلات كتبقى فهاد الجهاز")}
            {queue.length > 0 && <span>· <span className="num">{queue.length}</span> {t("en attente de synchronisation", "كتسنى الإرسال")}</span>}
          </p>
        </div>
        <div className="text-end">
          <p className="num font-display text-5xl leading-none text-white sm:text-6xl">{time}</p>
          <p className="mt-1 text-sm text-ivory/80">{date}</p>
        </div>
      </header>
      {syncErrors.length > 0 && (
        <div role="alert" className="border-b border-clay-200 bg-clay-50 px-6 py-3 text-sm text-clay-700 sm:px-12">
          <b>Pointages hors connexion refusés au retour du réseau :</b> {syncErrors.join(" · ")}. Prévenez la direction pour qu&apos;elle corrige.
          <button onClick={() => setSyncErrors([])} className="ms-3 font-semibold underline">Fermer</button>
        </div>
      )}

      {/* Écran 3 : confirmation */}
      {result && selected ? (
        <div className="flex flex-1 items-center justify-center p-6 sm:p-12">
          <div className={cn("w-full max-w-xl rounded-3xl border bg-paper p-8 text-center shadow-card sm:p-12", result.ok ? (result.offline ? "border-ochre-200" : "border-sage-200") : "border-clay-200")} role="status" aria-live="assertive">
            {result.ok ? (
              <>
                <p className={cn("mx-auto grid h-16 w-16 place-items-center rounded-full text-3xl", result.offline ? "bg-ochre-100 text-ochre-700" : "bg-sage-100 text-sage-700")} aria-hidden>{result.offline ? "⏳" : "✓"}</p>
                <p className="mt-4 text-2xl font-bold text-ink">{tr(ACTIONS.find((a) => a.kind === result.kind)?.done)} {t("à", "مع")} <span className="num">{hm(result.at)}</span></p>
                <p className="mt-2 font-display text-4xl text-ink">{result.employee}</p>
                {result.offline ? (
                  <p className="mt-6 rounded-2xl bg-ochre-50 px-4 py-3 text-lg font-semibold text-ochre-700">{t("Enregistré sur le kiosque · En attente de synchronisation", "تسجل فالجهاز · كيتسنى الإرسال")}</p>
                ) : (
                  <div className="mt-6 flex flex-wrap justify-center gap-3 text-sm">
                    {result.status && (
                      <span className={cn("rounded-full px-4 py-1.5 font-semibold", result.status === "en_retard" ? "bg-clay-100 text-clay-700" : "bg-sage-100 text-sage-700")}>
                        {STATUS_TEXT[result.status] ?? result.status}
                        {result.status === "en_retard" && result.late_minutes ? ` · ${result.late_minutes} min` : ""}
                      </span>
                    )}
                    {result.kind === "depart" && (
                      <span className="rounded-full bg-sand-100 px-4 py-1.5 text-ink-600">
                        Travaillé : {formatMinutes(result.worked_minutes)}
                        {result.overtime_minutes ? ` · Heures sup. : ${formatMinutes(result.overtime_minutes)}` : ""}
                      </span>
                    )}
                  </div>
                )}
                {!result.offline && (result.kind === "sortie" || result.kind === "retour") && typeof result.pause_left === "number" && (
                  <p className="mt-6 text-sm font-semibold text-mist-700">Pause restante aujourd&apos;hui : {result.pause_left} min</p>
                )}
              </>
            ) : (
              <>
                <p className="font-display text-4xl text-clay-700">{t("Pointage refusé", "التسجيل ترفض")}</p>
                <p className="mt-4 text-lg text-ink-600">{result.error}</p>
              </>
            )}
            <button onClick={result.ok ? reset : () => setResult(null)} className="mt-8 min-h-14 w-full rounded-2xl bg-brand px-8 text-lg font-bold text-white hover:bg-brand-700">
              {result.ok ? t("Terminer", "سالينا") : t("Réessayer", "عاود")}
            </button>
            {result.ok && !result.offline && (
              <button onClick={undo} disabled={pending} className="mt-3 min-h-tap w-full rounded-2xl px-6 text-base font-semibold text-clay-700 underline disabled:opacity-50">
                {t("Je me suis trompé : annuler", "غلطت: لغي")}
              </button>
            )}
          </div>
        </div>
      ) : selected ? (
        /* Écran 2 : la personne identifiée, son code PIN et le bouton qui correspond à son état */
        <div className="flex flex-1 flex-wrap items-start justify-center gap-10 p-6 sm:p-12 lg:gap-16">
          <div className="w-80">
            <button onClick={reset} className="mb-6 inline-flex min-h-tap items-center gap-2 text-base text-ink-500 hover:text-ink">
              <ArrowLeft className="h-5 w-5 rtl:rotate-180" /> {t("Changer de personne", "بدّل الشخص")}
            </button>
            <div className="flex items-center gap-4">
              <Face e={selected} size={72} />
              <div>
                <p className="text-sm font-semibold text-ink-500">{t("Bonjour", "السلام")}</p>
                <p className="font-display text-4xl leading-tight">{selected.first_name}</p>
              </div>
            </div>
            <p className="mt-8 text-sm font-semibold text-ink-500">{t("Tapez votre code PIN", "دخّل الرمز السري ديالك")}</p>
            <div className="mt-3 flex gap-3" aria-label={`${pin.length} chiffre(s) saisi(s)`}>
              {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                <span key={i} className={cn("h-4 w-4 rounded-full border-2", i < pin.length ? "border-charcoal bg-charcoal" : "border-line-strong")} />
              ))}
            </div>
            {!selected.has_pin && <p className="mt-4 text-sm font-semibold text-clay-700">{t("Aucun PIN défini : contactez la direction.", "ما عندكش رمز: كلم الإدارة.")}</p>}
            <div className="mt-6 grid grid-cols-3 gap-3">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((k) =>
                k === "" ? <span key="blank" /> : (
                  <button key={k} aria-label={k === "del" ? "Effacer" : k}
                    onClick={() => (k === "del" ? setPin((p) => p.slice(0, -1)) : setPin((p) => (p.length < 6 ? p + k : p)))}
                    className="num flex h-16 items-center justify-center rounded-2xl border border-line bg-paper font-display text-3xl text-ink transition active:scale-95 active:bg-sand-100">
                    {k === "del" ? <Delete className="h-6 w-6 text-ink-500" strokeWidth={1.5} /> : k}
                  </button>
                ),
              )}
            </div>
          </div>
          <div className="w-full max-w-md pt-2 lg:pt-16">
            {mainAction ? (
              <button disabled={pin.length < 4 || pending} onClick={() => punch(mainAction.kind)}
                className="flex min-h-24 w-full items-center justify-center gap-4 rounded-3xl bg-brand px-6 text-2xl font-bold text-white shadow-pop transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40">
                <mainAction.icon className="h-8 w-8" strokeWidth={2} aria-hidden />
                {pending ? t("Enregistrement…", "كيتسجل…") : tr(mainAction.label)}
              </button>
            ) : selected.last_kind === "depart" ? (
              <p className="rounded-2xl bg-sand-100 px-6 py-5 text-lg font-semibold text-ink-600">{t("Journée déjà terminée.", "النهار سالا.")}</p>
            ) : null}
            {pin.length < 4 && mainAction && <p className="mt-2 text-center text-sm text-ink-500">{t("Tapez votre code PIN pour activer le bouton.", "دخّل الرمز باش يخدم الزر.")}</p>}
            {canExit && !askMotif && (
              <button disabled={pin.length < 4 || pending} onClick={() => punch("sortie")}
                className="mt-4 flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl border border-line-strong bg-paper px-6 text-lg font-semibold text-ink hover:bg-sand-50 disabled:opacity-40">
                <PauseCircle className="h-6 w-6" aria-hidden /> {t("Sortie (pause, achat…)", "خروج (استراحة، شراء…)")}
              </button>
            )}
            {askMotif && (
              <div className="mt-4 space-y-2 rounded-2xl bg-paper p-4 ring-1 ring-line">
                <p className="text-sm font-bold text-ink-600">{t("Pourquoi sortez-vous ?", "علاش خارج؟")}</p>
                {MOTIFS.map((m) => (
                  <button key={m.key} disabled={pin.length < 4 || pending} onClick={() => punch("sortie", m.key)}
                    className="min-h-14 w-full rounded-xl bg-sand-50 px-4 text-start text-lg font-semibold ring-1 ring-line hover:bg-brand-50 disabled:opacity-40">{m.label}</button>
                ))}
                <button onClick={() => setAskMotif(false)} className="min-h-tap w-full text-sm text-ink-500">{t("Annuler", "لغي")}</button>
              </div>
            )}
            {undoMsg && <p className={cn("mt-4 rounded-2xl px-6 py-4 font-semibold", undoMsg.ok ? "bg-sage-100 text-sage-700" : "bg-clay-100 text-clay-700")}>{undoMsg.text}</p>}
            {selected.last_kind !== null && online && (
              <button onClick={undo} disabled={pin.length < 4 || pending}
                className="mt-4 min-h-tap w-full rounded-2xl px-6 text-start text-sm font-semibold text-clay-700 underline disabled:opacity-40">
                {t("Erreur ? Annuler mon dernier pointage (moins de 5 min)", "غلطة؟ لغي آخر تسجيل (أقل من 5 دقايق)")}
              </button>
            )}
            <p className="mt-6 text-xs text-ink-400">{online ? t("L'heure enregistrée est celle du serveur, pas celle de cet ordinateur.", "الساعة المسجلة هي ديال السيرفر.") : t("Sans réseau, l'heure de cet ordinateur est gardée puis vérifiée à l'envoi.", "بلا أنترنيت، كتتسجل ساعة هاد الجهاز وكتتأكد من بعد.")}</p>
          </div>
        </div>
      ) : (
        /* Écran 1 : choix de la personne */
        <div className="flex-1 px-6 py-8 sm:px-12 sm:py-10">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-6">
            <p className="font-display text-3xl text-ink">{t("Touchez votre nom", "ضغط على سميتك")}</p>
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" strokeWidth={1.5} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Rechercher…", "قلّب…")} aria-label={t("Rechercher un nom", "قلّب على سمية")} className="field h-12 ps-11 text-base" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            {filtered.map((e) => (
              <button key={e.id} onClick={() => { setSelected(e); setPin(""); }}
                className="flex flex-col items-center rounded-2xl border border-line bg-paper px-4 py-6 text-center transition hover:border-brass hover:shadow-pop">
                <Face e={e} size={64} />
                <p className="mt-3 text-lg font-semibold text-ink">{e.first_name}</p>
                <span className={cn("mt-3 rounded-full px-3 py-1 text-sm font-semibold",
                  e.last_kind === null ? "bg-sand-100 text-ink-600" : e.last_kind === "depart" ? "bg-charcoal text-white" : e.last_kind === "sortie" ? "bg-ochre-100 text-ochre-700" : "bg-sage-100 text-sage-700")}>
                  {e.last_kind === null ? t("Non pointé", "ما سجلش") : e.last_kind === "depart" ? t("Parti", "مشى") : e.last_kind === "sortie" ? t("Sorti", "خارج") : t("Présent", "حاضر")}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Face({ e, size }: { e: KioskEmployee; size: number }) {
  if (e.photo_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={e.photo_url} alt="" width={size} height={size} className="rounded-full object-cover ring-1 ring-line" style={{ width: size, height: size }} />;
  }
  return (
    <span className={cn("inline-flex items-center justify-center rounded-full font-display font-semibold ring-1", faceColor(e.first_name + e.last_name))} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {(e.first_name[0] ?? "") + (e.last_name?.[0] ?? "")}
    </span>
  );
}

const FACE_COLORS = [
  "bg-rose-100 text-rose-700 ring-rose-200", "bg-mist-100 text-mist-700 ring-mist-200", "bg-ochre-100 text-ochre-700 ring-ochre-200",
  "bg-sage-100 text-sage-700 ring-sage-200", "bg-plum-100 text-plum-700 ring-plum-200", "bg-clay-100 text-clay-700 ring-clay-200",
  "bg-teal-100 text-teal-700 ring-teal-200",
];
function faceColor(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FACE_COLORS[h % FACE_COLORS.length];
}
