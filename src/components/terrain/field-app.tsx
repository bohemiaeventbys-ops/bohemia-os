"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, CloudOff, Download, FileText, LogIn, LogOut, MapPin, Package, Phone, ScanLine, Trash2, Wifi } from "lucide-react";
import { downloadPack, getBlob, loadPack, revalidatePack, savePack, type Pack, type PackEvent } from "@/lib/client/field-pack";
import { enqueue, flush, getMeta, listOps, onQueueChange, removeOp, retry, type Op } from "@/lib/client/field-queue";
import { QrScanner } from "./qr-scanner";
import { shrink } from "@/components/ui/photo-input";

type Lang = "fr" | "ar";
const D = {
  fr: {
    title: "Terrain hors connexion", none: "Aucun dossier sur ce téléphone.", download: "Télécharger pour le terrain", update: "Mettre à jour",
    offline: "Hors connexion", online: "Connecté", lastSync: "Dernière synchro", never: "jamais", expires: "Copie effacée le", queue: "Envoi",
    waiting: "en attente", retry: "Réessayer", keep: "Garder ma version", remove: "Retirer", back: "Dossiers",
    tabInfo: "Fiche", tabMat: "Matériel", tabCheck: "Checklist", tabPhoto: "Photos", tabDocs: "Documents",
    arrive: "Je suis arrivé(e) sur place", leave: "Je pars du lieu", loading: "Chargement", ret: "Retour", camera: "Scanner une étiquette", stop: "Arrêter",
    manual: "Ou tapez la référence", ok: "OK", noCam: "Caméra indisponible : tapez la référence.", good: "Bon état", damaged: "Abîmé",
    notHere: "n'est pas dans ce dossier.", already: "déjà compté.", full: "Tout est déjà compté pour", queued: "Enregistré sur le téléphone",
    reserved: "réservé", loaded: "chargé", back2: "revenu", missing: "manquant", dmg: "abîmé", conflict: "Conflit : réservé ailleurs aussi",
    install: "Photo d'installation", proof: "Preuve de livraison", note: "Note (facultatif)", noDocs: "Aucun document autorisé.",
    team: "Équipe", access: "Accès", contact: "Contact sur place", st: { attente: "En attente", envoi: "Envoi…", ok: "Envoyé", erreur: "Erreur", refuse: "Refusé", conflit: "Conflit" },
    dl: "Téléchargement", removed: "dossier(s) retiré(s) : vous n'y êtes plus affecté(e).", login: "Se connecter",
  },
  ar: {
    title: "العمل الميداني بدون إنترنت", none: "لا يوجد ملف على هذا الهاتف.", download: "تحميل للعمل الميداني", update: "تحديث",
    offline: "بدون إنترنت", online: "متصل", lastSync: "آخر مزامنة", never: "أبداً", expires: "تُحذف النسخة يوم", queue: "الإرسال",
    waiting: "في الانتظار", retry: "إعادة المحاولة", keep: "الاحتفاظ بنسختي", remove: "حذف", back: "الملفات",
    tabInfo: "البطاقة", tabMat: "المعدات", tabCheck: "قائمة التحقق", tabPhoto: "الصور", tabDocs: "الوثائق",
    arrive: "وصلت إلى المكان", leave: "أغادر المكان", loading: "التحميل", ret: "الإرجاع", camera: "مسح الملصق", stop: "إيقاف",
    manual: "أو اكتب المرجع", ok: "موافق", noCam: "الكاميرا غير متاحة: اكتب المرجع.", good: "حالة جيدة", damaged: "تالف",
    notHere: "ليس في هذا الملف.", already: "محسوب مسبقاً.", full: "تم احتساب الكل لـ", queued: "تم الحفظ على الهاتف",
    reserved: "محجوز", loaded: "محمّل", back2: "رجع", missing: "ناقص", dmg: "تالف", conflict: "تعارض: محجوز في مكان آخر",
    install: "صورة التركيب", proof: "إثبات التسليم", note: "ملاحظة (اختياري)", noDocs: "لا توجد وثائق مسموحة.",
    team: "الفريق", access: "الوصول", contact: "جهة الاتصال", st: { attente: "في الانتظار", envoi: "جارٍ الإرسال", ok: "أُرسل", erreur: "خطأ", refuse: "مرفوض", conflit: "تعارض" },
    dl: "التحميل", removed: "ملف(ات) حُذفت: لم تعد مكلفاً بها.", login: "تسجيل الدخول",
  },
};
type Dict = typeof D.fr;

const fmt = (iso: string | null | undefined, withDay = true) =>
  iso ? new Intl.DateTimeFormat("fr-FR", { ...(withDay ? { weekday: "short", day: "numeric", month: "short" } : {}), hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" }).format(new Date(iso)) : "";
const itemRef = (code: string) => code.split("-").slice(0, 2).join("-");

export function FieldApp() {
  const [lang, setLang] = useState<Lang>("fr");
  const t = D[lang];
  const [pack, setPack] = useState<Pack | null>(null);
  const [ready, setReady] = useState(false);
  const [ops, setOps] = useState<Op[]>([]);
  const [online, setOnline] = useState(true);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const refreshOps = useCallback(async () => { setOps(await listOps()); setLastSync((await getMeta<string>("last_sync")) ?? null); }, []);

  const download = useCallback(async (quiet = false) => {
    try {
      if (!quiet) setProgress(`${t.dl}…`);
      const p = await downloadPack((n, total) => !quiet && setProgress(`${t.dl} ${n}/${total}`));
      setPack(await loadPack() ?? p);
      setNeedLogin(false);
      // garde aussi les fichiers de l'écran pour l'ouvrir en mode avion
      try {
        const c = await caches.open("bohemia-terrain-v1");
        const urls = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.includes("/_next/static/"));
        await Promise.all(urls.map((u) => c.add(u).catch(() => null)));
      } catch { /* pas de cache */ }
    } catch (e) {
      if (!quiet) setNotice((e as Error).message);
      if (/Connectez/.test((e as Error).message)) setNeedLogin(true);
    } finally {
      setProgress(null);
    }
  }, [t.dl]);

  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    await flush();
    const r = await revalidatePack();
    if (r?.removed) setNotice(`${r.removed} ${t.removed}`);
    // disponibilité réelle du stock revérifiée : on recharge le dossier
    if (r) await download(true);
    else setPack(await loadPack());
    await refreshOps();
  }, [download, refreshOps, t.removed]);

  useEffect(() => {
    const saved = localStorage.getItem("terrain-lang");
    if (saved === "ar" || saved === "fr") setLang(saved);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw-terrain.js").catch(() => null);
    setOnline(navigator.onLine);
    (async () => {
      setPack(await loadPack());
      await refreshOps();
      setReady(true);
      const want = new URLSearchParams(location.search).get("e");
      if (want) setOpenId(want);
      if (navigator.onLine) {
        if (new URLSearchParams(location.search).has("telecharger") || !(await loadPack())) await download();
        await sync();
      }
    })();
    const up = () => { setOnline(true); sync(); };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const off = onQueueChange(() => { refreshOps(); });
    const timer = setInterval(() => { if (navigator.onLine) flush().then(refreshOps); }, 30000);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); off(); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Met à jour la copie locale tout de suite (avant l'envoi au serveur). */
  const patchEvent = useCallback(async (id: string, fn: (e: PackEvent) => PackEvent) => {
    const cur = await loadPack();
    if (!cur) return;
    const next = { ...cur, events: cur.events.map((e) => (e.id === id ? fn(e) : e)) };
    await savePack(next);
    setPack(next);
  }, []);

  const act = useCallback(async (op: Parameters<typeof enqueue>[0]) => {
    await enqueue(op);
    await refreshOps();
    if (navigator.onLine) flush().then(refreshOps);
  }, [refreshOps]);

  const pending = ops.filter((o) => o.status !== "ok");
  const ev = pack?.events.find((e) => e.id === openId) ?? null;
  const setL = (l: Lang) => { setLang(l); localStorage.setItem("terrain-lang", l); };

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className="mx-auto max-w-2xl space-y-4 px-3 py-4 pb-24">
      <header className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{t.title}</h1>
          <div className="flex gap-1 text-sm font-bold">
            {(["fr", "ar"] as Lang[]).map((l) => (
              <button key={l} type="button" onClick={() => setL(l)} className={`rounded-lg px-2.5 py-1 ${lang === l ? "bg-ink text-white" : "bg-paper ring-1 ring-line"}`}>{l === "fr" ? "FR" : "ع"}</button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <span data-testid="net" className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${online ? "bg-sage-100 text-sage-800" : "bg-clay-100 text-clay-700"}`}>
            {online ? <Wifi className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />} {online ? t.online : t.offline}
          </span>
          <span className="rounded-full bg-paper px-3 py-1 ring-1 ring-line">{t.lastSync} : <b data-testid="last-sync">{lastSync ? fmt(lastSync) : t.never}</b></span>
          {pack && <span className="rounded-full bg-paper px-3 py-1 ring-1 ring-line">{t.expires} {fmt(pack.expires_at)}</span>}
        </div>
        {online && (
          <button type="button" onClick={() => download()} disabled={!!progress} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-olive-700 text-[17px] font-bold text-white shadow-card disabled:opacity-60">
            <Download className="h-6 w-6" /> {progress ?? (pack ? t.update : t.download)}
          </button>
        )}
        {online && <a href="/terrain" className="inline-flex items-center gap-1 text-[15px] font-semibold text-ink-500"><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {lang === "ar" ? "الرجوع إلى التطبيق" : "Retour à l'application"}</a>}
        {needLogin && <a href="/connexion?suite=/hors-ligne" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-ink font-bold text-white"><LogIn className="h-5 w-5" /> {t.login}</a>}
        {notice && <p role="status" className="rounded-xl bg-ochre-50 px-3 py-2 text-[15px] font-semibold text-ochre-700">{notice}</p>}
      </header>

      {pending.length > 0 && <QueuePanel t={t} ops={pending} onChange={refreshOps} />}

      {!ready ? null : !pack || !pack.events.length ? (
        <p className="rounded-2xl bg-paper px-5 py-10 text-center text-[17px] font-semibold text-ink-400 ring-1 ring-line">{t.none}</p>
      ) : ev ? (
        <EventView t={t} ev={ev} pack={pack} ops={ops} onBack={() => setOpenId(null)} act={act} patch={patchEvent} />
      ) : (
        <ul className="space-y-2">
          {pack.events.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => setOpenId(e.id)} className="w-full rounded-2xl bg-paper p-4 text-start ring-1 ring-line">
                <p className="text-[17px] font-bold">{e.name}</p>
                <p className="text-[14px] text-ink-500">{new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(e.event_date + "T12:00:00Z"))}{e.address ? ` · ${e.address}` : ""}</p>
                <p className="mt-1 text-[13px] text-ink-400">{e.materials.length} article(s) · {e.design.length} design · {e.docs.length} doc.</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function QueuePanel({ t, ops, onChange }: { t: Dict; ops: Op[]; onChange: () => void }) {
  const tone: Record<string, string> = { attente: "bg-ochre-100 text-ochre-700", envoi: "bg-mist-100 text-mist-700", erreur: "bg-clay-100 text-clay-700", refuse: "bg-clay-100 text-clay-700", conflit: "bg-rose-100 text-rose-700", ok: "bg-sage-100 text-sage-800" };
  return (
    <section data-testid="queue" className="space-y-2 rounded-2xl bg-paper p-3 ring-1 ring-line">
      <h2 className="font-bold">{t.queue} : {ops.length} {t.waiting}</h2>
      <ul className="space-y-1.5">
        {ops.map((o) => (
          <li key={o.uid} className="flex flex-wrap items-center gap-2 text-[14px]">
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tone[o.status]}`}>{t.st[o.status]}</span>
            <span className="flex-1">{o.label}{o.message ? <span className="block text-ink-500">{o.message}</span> : null}</span>
            {(o.status === "erreur" || o.status === "refuse") && <button type="button" onClick={() => retry(o.uid).then(onChange)} className="rounded-lg bg-ink px-2.5 py-1 text-xs font-bold text-white">{t.retry}</button>}
            {o.status === "conflit" && o.type === "check" && <button type="button" onClick={() => retry(o.uid, true).then(onChange)} className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white">{t.keep}</button>}
            {o.status !== "envoi" && o.status !== "attente" && <button type="button" onClick={() => removeOp(o.uid).then(onChange)} aria-label={t.remove} className="rounded-lg p-1 text-ink-400"><Trash2 className="h-4 w-4" /></button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

type Tab = "info" | "mat" | "check" | "photo" | "docs";

function EventView({ t, ev, pack, ops, onBack, act, patch }: {
  t: Dict; ev: PackEvent; pack: Pack; ops: Op[]; onBack: () => void;
  act: (op: Parameters<typeof enqueue>[0]) => Promise<void>; patch: (id: string, fn: (e: PackEvent) => PackEvent) => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("info");
  const base = { event_id: ev.id, employee_id: pack.employee_id };
  const lastPunch = ev.punches.at(-1)?.kind;

  const punch = async (kind: "arrivee" | "depart") => {
    const at = new Date().toISOString();
    let pos: { lat?: number; lng?: number } = {};
    try {
      const p = await new Promise<GeolocationPosition>((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 4000, maximumAge: 60000 }));
      pos = { lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 };
    } catch { /* sans position */ }
    await patch(ev.id, (e) => ({ ...e, punches: [...e.punches, { kind, at }] }));
    await act({ ...base, type: "punch", payload: { kind, at, ...pos }, label: `${kind === "arrivee" ? t.arrive : t.leave} · ${fmt(at, false)}` });
  };

  const tabs: [Tab, string][] = [["info", t.tabInfo], ["mat", t.tabMat], ["check", t.tabCheck], ["photo", t.tabPhoto], ["docs", t.tabDocs]];
  return (
    <section className="space-y-3">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-[15px] font-semibold text-ink-500"><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {t.back}</button>
      <h2 className="text-xl font-bold">{ev.name}</h2>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={lastPunch === "arrivee"} onClick={() => punch("arrivee")} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-sage-600 font-bold text-white disabled:opacity-40"><LogIn className="h-5 w-5" /> {t.arrive}</button>
        <button type="button" disabled={lastPunch !== "arrivee"} onClick={() => punch("depart")} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-clay-600 font-bold text-white disabled:opacity-40"><LogOut className="h-5 w-5" /> {t.leave}</button>
      </div>
      {ev.punches.length > 0 && <p className="text-[14px] text-ink-500">{ev.punches.map((p) => `${p.kind === "arrivee" ? "↘" : "↗"} ${fmt(p.at, false)}`).join("   ")}</p>}
      <nav className="flex gap-1 overflow-x-auto">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`shrink-0 rounded-xl px-3 py-2 text-[15px] font-bold ${tab === k ? "bg-ink text-white" : "bg-paper ring-1 ring-line"}`}>{l}</button>
        ))}
      </nav>
      {tab === "info" && <Info t={t} ev={ev} />}
      {tab === "mat" && <Materials t={t} ev={ev} ops={ops} act={act} base={base} patch={patch} />}
      {tab === "check" && <Checklist ev={ev} act={act} base={base} patch={patch} />}
      {tab === "photo" && <Photos t={t} ev={ev} ops={ops} act={act} base={base} />}
      {tab === "docs" && <Docs t={t} ev={ev} />}
    </section>
  );
}

function Info({ t, ev }: { t: Dict; ev: PackEvent }) {
  return (
    <div className="space-y-3 rounded-2xl bg-paper p-4 ring-1 ring-line text-[15px]">
      {ev.address && <p className="flex gap-2"><MapPin className="h-5 w-5 shrink-0 text-rose-600" /> {ev.address}</p>}
      <div className="grid grid-cols-2 gap-2">
        {ev.times.map((x) => <div key={x.label} className="rounded-xl bg-sand-50 px-3 py-2"><p className="text-xs font-semibold text-ink-500">{x.label}</p><p className="font-bold" dir="ltr">{fmt(x.at)}</p></div>)}
      </div>
      {ev.access_notes && <p><b>{t.access} :</b> {ev.access_notes}</p>}
      {(ev.site_contact_name || ev.site_contact_phone) && (
        <p className="flex items-center gap-2"><b>{t.contact} :</b> {ev.site_contact_name}
          {ev.site_contact_phone && <a className="inline-flex items-center gap-1 rounded-lg bg-sage-100 px-2 py-1 font-bold text-sage-800" href={`tel:${ev.site_contact_phone.replace(/[^\d+]/g, "")}`}><Phone className="h-4 w-4" /> {ev.site_contact_phone}</a>}
        </p>
      )}
      {ev.team.length > 0 && <p><b>{t.team} :</b> {ev.team.map((m) => m.name + (m.role ? ` (${m.role})` : "")).join(", ")}</p>}
      {ev.design.length > 0 && <div className="grid grid-cols-2 gap-2">{ev.design.filter((d) => !d.pdf).map((d) => <BlobImg key={d.key} k={d.key} alt={d.title} />)}</div>}
    </div>
  );
}

function BlobImg({ k, alt }: { k: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    getBlob(k).then((b) => { if (b) { u = URL.createObjectURL(b); setUrl(u); } });
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [k]);
  if (!url) return <div className="flex aspect-square items-center justify-center rounded-xl bg-sand-100 text-xs text-ink-400">{alt}</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={alt} className="aspect-square w-full rounded-xl object-cover ring-1 ring-line" /></a>;
}

function Materials({ t, ev, ops, act, base, patch }: {
  t: Dict; ev: PackEvent; ops: Op[]; base: { event_id: string; employee_id: string };
  act: (op: Parameters<typeof enqueue>[0]) => Promise<void>; patch: (id: string, fn: (e: PackEvent) => PackEvent) => Promise<void>;
}) {
  const [mode, setMode] = useState<"chargement" | "retour">("chargement");
  const [cond, setCond] = useState<"bon" | "abime">("bon");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Pièces à l'unité déjà scannées (sur le téléphone) : pas de double comptage même hors connexion
  const scannedUnits = useMemo(() => new Set(ops.filter((o) => o.type === "scan" && o.event_id === ev.id && o.status !== "refuse")
    .map((o) => `${o.payload.mode}|${o.payload.code}`)), [ops, ev.id]);

  const onCode = async (code: string) => {
    const m = ev.materials.find((x) => x.ref_code === code || x.ref_code === itemRef(code));
    if (!m) return setMsg({ ok: false, text: `${code} ${t.notHere}` });
    const isUnit = code !== m.ref_code;
    if (isUnit && scannedUnits.has(`${mode}|${code}`)) return setMsg({ ok: false, text: `${code} ${t.already}` });
    if (mode === "chargement" && m.loaded >= m.reserved) return setMsg({ ok: false, text: `${t.full} « ${m.name} » (${m.loaded}/${m.reserved})` });
    if (mode === "retour" && m.back_ok + m.back_damaged >= Math.max(m.loaded, m.reserved)) return setMsg({ ok: false, text: `${t.full} « ${m.name} »` });
    await patch(ev.id, (e) => ({ ...e, materials: e.materials.map((x) => x.line_id !== m.line_id ? x : mode === "chargement"
      ? { ...x, loaded: x.loaded + 1, missing: x.missing + 1 }
      : { ...x, back_ok: x.back_ok + (cond === "bon" ? 1 : 0), back_damaged: x.back_damaged + (cond === "abime" ? 1 : 0), missing: Math.max(x.missing - 1, 0) }) }));
    await act({ ...base, type: "scan", payload: { code, mode, qty: 1, condition: mode === "retour" ? cond : "bon", note: note || null, at: new Date().toISOString() },
      label: `${mode === "chargement" ? t.loading : t.ret} · ${m.name} (${code})${mode === "retour" && cond === "abime" ? ` · ${t.damaged}` : ""}` });
    setNote("");
    setMsg({ ok: true, text: `✓ ${m.name} · ${t.queued}` });
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {(["chargement", "retour"] as const).map((x) => (
          <button key={x} type="button" onClick={() => setMode(x)} className={`h-12 rounded-xl font-bold ${mode === x ? "bg-mist-600 text-white" : "bg-paper ring-1 ring-line"}`}>{x === "chargement" ? t.loading : t.ret}</button>
        ))}
      </div>
      {mode === "retour" && (
        <div className="space-y-2 rounded-2xl bg-paper p-3 ring-1 ring-line">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setCond("bon")} className={`h-11 rounded-xl font-bold ${cond === "bon" ? "bg-sage-600 text-white" : "bg-sand-50"}`}>{t.good}</button>
            <button type="button" onClick={() => setCond("abime")} className={`h-11 rounded-xl font-bold ${cond === "abime" ? "bg-clay-600 text-white" : "bg-sand-50"}`}>{t.damaged}</button>
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.note} className="h-11 w-full rounded-xl bg-sand-50 px-3 text-[16px] outline-none ring-1 ring-line" />
        </div>
      )}
      <QrScanner onCode={onCode} labels={{ camera: t.camera, stop: t.stop, manual: t.manual, ok: t.ok, noCam: t.noCam }} />
      {msg && <p data-testid="scan-msg" className={`rounded-xl px-3 py-2 text-[15px] font-bold ${msg.ok ? "bg-sage-100 text-sage-800" : "bg-clay-100 text-clay-700"}`}>{msg.text}</p>}
      <ul className="space-y-2">
        {ev.materials.map((m) => (
          <li key={m.line_id} className="flex items-center gap-3 rounded-2xl bg-paper p-3 ring-1 ring-line">
            {m.photo ? <div className="h-14 w-14 shrink-0"><BlobImg k={m.photo} alt={m.name} /></div> : <Package className="h-8 w-8 shrink-0 text-ink-300" />}
            <div className="min-w-0 flex-1">
              <p className="font-bold">{m.name} <span className="text-xs font-semibold text-ink-400" dir="ltr">{m.ref_code}</span></p>
              <p className="text-[13px] text-ink-500">
                {m.reserved} {t.reserved} · {m.loaded} {t.loaded} · {m.back_ok + m.back_damaged} {t.back2}
                {m.back_damaged > 0 && <span className="text-clay-700"> · {m.back_damaged} {t.dmg}</span>}
                {m.back_ok + m.back_damaged > 0 && m.missing > 0 && <span className="text-clay-700"> · {m.missing} {t.missing}</span>}
              </p>
              {m.available < m.reserved && <p className="flex items-center gap-1 text-[13px] font-bold text-clay-700"><AlertTriangle className="h-4 w-4" /> {t.conflict}</p>}
            </div>
            {m.loaded >= m.reserved && <CheckCircle2 className="h-6 w-6 text-sage-600" />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Checklist({ ev, act, base, patch }: {
  ev: PackEvent; base: { event_id: string; employee_id: string };
  act: (op: Parameters<typeof enqueue>[0]) => Promise<void>; patch: (id: string, fn: (e: PackEvent) => PackEvent) => Promise<void>;
}) {
  const toggle = async (c: PackEvent["checklist"][number]) => {
    const done = !c.done;
    await patch(ev.id, (e) => ({ ...e, checklist: e.checklist.map((x) => (x.id === c.id ? { ...x, done } : x)) }));
    // updated_at = version vue par ce téléphone : si quelqu'un l'a changée entre-temps, conflit signalé
    await act({ ...base, type: "check", payload: { item_id: c.id, done, base: c.updated_at }, label: `${done ? "☑" : "☐"} ${c.label}` });
  };
  return (
    <ul className="space-y-2">
      {ev.checklist.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => toggle(c)} className={`flex w-full items-center gap-3 rounded-2xl p-4 text-start text-[16px] font-semibold ring-1 ${c.done ? "bg-sage-50 ring-sage-200" : "bg-paper ring-line"}`}>
            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${c.done ? "bg-sage-600 text-white" : "ring-2 ring-line-strong"}`}>{c.done ? "✓" : ""}</span> {c.label}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Photos({ t, ev, ops, act, base }: { t: Dict; ev: PackEvent; ops: Op[]; base: { event_id: string; employee_id: string }; act: (op: Parameters<typeof enqueue>[0]) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const add = async (files: FileList | null, kind: "photo_installation" | "preuve_livraison") => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      const small = await shrink(f).catch(() => f);
      await act({ ...base, type: "photo", payload: { kind }, blob: small, label: `${kind === "preuve_livraison" ? t.proof : t.install} · ${fmt(new Date().toISOString(), false)}` });
    }
    setBusy(false);
  };
  const local = ops.filter((o) => o.type === "photo" && o.event_id === ev.id && o.blob);
  return (
    <div className="space-y-3">
      {(["photo_installation", "preuve_livraison"] as const).map((k) => (
        <label key={k} className={`flex h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl font-bold text-white ${k === "photo_installation" ? "bg-rose-600" : "bg-teal-600"}`}>
          <Camera className="h-6 w-6" /> {busy ? "…" : k === "photo_installation" ? t.install : t.proof}
          <input type="file" accept="image/*" capture="environment" multiple className="sr-only" data-testid={`photo-${k}`} onChange={(e) => { add(e.target.files, k); e.target.value = ""; }} />
        </label>
      ))}
      <div className="grid grid-cols-3 gap-2">
        {local.map((o) => <LocalImg key={o.uid} blob={o.blob!} />)}
        {ev.photos.map((p) => <BlobImg key={p.key} k={p.key} alt="" />)}
      </div>
    </div>
  );
}

function LocalImg({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" className="aspect-square w-full rounded-xl object-cover ring-2 ring-ochre-300" /> : null;
}

function Docs({ t, ev }: { t: Dict; ev: PackEvent }) {
  const all = useMemo(() => [...ev.docs.map((d) => ({ key: d.key, label: d.label })), ...ev.design.filter((d) => d.pdf).map((d) => ({ key: d.key, label: d.title }))], [ev]);
  // Liens préparés à l'avance : l'iPhone n'ouvre un nouvel onglet que sur un vrai lien touché
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const made: string[] = [];
    Promise.all(all.map(async (d) => { const b = await getBlob(d.key); if (!b) return null; const u = URL.createObjectURL(b); made.push(u); return [d.key, u] as const; }))
      .then((r) => setUrls(Object.fromEntries(r.filter((x): x is readonly [string, string] => !!x))));
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [all]);
  if (!all.length) return <p className="rounded-2xl bg-paper p-5 text-center text-ink-400 ring-1 ring-line">{t.noDocs}</p>;
  return (
    <ul className="space-y-2">
      {all.map((d) => (
        <li key={d.key}>
          <a href={urls[d.key] ?? undefined} target="_blank" rel="noreferrer" download={`${d.label}.pdf`} aria-disabled={!urls[d.key]}
            className="flex w-full items-center gap-3 rounded-2xl bg-paper p-4 text-start font-bold ring-1 ring-line aria-disabled:opacity-50">
            <FileText className="h-6 w-6 text-mist-600" /> {d.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

export function TerrainDownloadButton() {
  return (
    <a href="/hors-ligne?telecharger=1" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-olive-700 text-[17px] font-bold text-white shadow-card">
      <Download className="h-6 w-6" /> Télécharger pour le terrain <ScanLine className="h-5 w-5 opacity-80" />
    </a>
  );
}
