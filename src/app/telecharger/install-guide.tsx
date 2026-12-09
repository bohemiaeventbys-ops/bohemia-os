"use client";

import { useEffect, useState } from "react";

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Installer l'appli sur le téléphone : bouton direct (Android) ou étapes Safari (iPhone). */
export function InstallGuide({ link }: { link: string }) {
  const [os, setOs] = useState<"ios" | "android" | "pc">("android");
  const [prompt, setPrompt] = useState<BIP | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    setOs(/iPhone|iPad|iPod/i.test(ua) || (ua.includes("Mac") && navigator.maxTouchPoints > 1) ? "ios" : /Android/i.test(ua) ? "android" : "pc");
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
    if (standalone) setDone(true);
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as BIP); };
    const onInstalled = () => setDone(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const r = await prompt.userChoice;
    if (r.outcome === "accepted") setDone(true);
    setPrompt(null);
  };

  const step = (n: number, fr: string, ar: string) => (
    <li className="flex gap-3 rounded-2xl bg-white p-4 shadow-card ring-2 ring-mist-200">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mist-600 text-lg font-bold text-white">{n}</span>
      <div><p className="text-lg font-bold leading-snug">{fr}</p><p lang="ar" dir="rtl" className="text-base text-ink-500">{ar}</p></div>
    </li>
  );

  if (done) return <p className="rounded-2xl bg-sage-100 px-4 py-5 text-center text-xl font-bold text-sage-700">✅ L&apos;appli est installée. Ouvrez « Bohemia » sur l&apos;écran d&apos;accueil.</p>;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOs("ios")} className={`min-h-14 rounded-2xl text-lg font-bold ring-2 ${os === "ios" ? "bg-ink text-white ring-ink" : "bg-white ring-line"}`}> iPhone</button>
        <button type="button" onClick={() => setOs("android")} className={`min-h-14 rounded-2xl text-lg font-bold ring-2 ${os !== "ios" ? "bg-sage-600 text-white ring-sage-700" : "bg-white ring-line"}`}>🤖 Android</button>
      </div>

      {os === "ios" ? (
        <ol className="space-y-3">
          {step(1, "Ouvrez ce lien avec Safari (la boussole bleue).", "حل هاد الرابط ب Safari (البوصلة الزرقا).")}
          {step(2, "Touchez le bouton Partager ⬆️ (carré avec une flèche), en bas.", "ضغط على زر المشاركة ⬆️ (مربع فيه سهم)، لتحت.")}
          {step(3, "Descendez et touchez « Sur l'écran d'accueil » ➕.", "نزل وضغط على « إضافة إلى الشاشة الرئيسية » ➕.")}
          {step(4, "Touchez « Ajouter ». L'icône Bohemia apparaît : c'est fini.", "ضغط « إضافة ». غادي تبان أيقونة Bohemia: سالينا.")}
        </ol>
      ) : (
        <div className="space-y-3">
          {prompt && (
            <button type="button" onClick={install} className="flex min-h-16 w-full items-center justify-center rounded-2xl bg-sage-600 px-4 text-xl font-bold text-white shadow-card">
              📲 Installer l&apos;appli · ثبت التطبيق
            </button>
          )}
          <ol className="space-y-3">
            {step(1, "Ouvrez ce lien avec Chrome.", "حل هاد الرابط ب Chrome.")}
            {step(2, prompt ? "Touchez le bouton vert « Installer l'appli »." : "Touchez les 3 points ⋮ en haut à droite.", prompt ? "ضغط على الزر الأخضر « ثبت التطبيق »." : "ضغط على 3 نقط ⋮ لفوق على اليمين.")}
            {!prompt && step(3, "Touchez « Installer l'application » (ou « Ajouter à l'écran d'accueil »).", "ضغط « تثبيت التطبيق » (ولا « إضافة إلى الشاشة الرئيسية »).")}
            {step(prompt ? 3 : 4, "Touchez « Installer ». L'icône Bohemia apparaît : c'est fini.", "ضغط « تثبيت ». غادي تبان أيقونة Bohemia: سالينا.")}
          </ol>
        </div>
      )}

      <p className="rounded-2xl bg-ochre-50 px-4 py-3 text-base font-semibold text-ochre-700">
        ⏰ Le pointage marche seulement au bureau, sur le wifi de l&apos;atelier.
        <span lang="ar" dir="rtl" className="block">⏰ التسجيل ديال الحضور كيخدم غير فالخدمة، على الويفي ديال الأتولي.</span>
      </p>

      <a href={`https://wa.me/?text=${encodeURIComponent(`📲 Installez l'appli Bohemia sur votre téléphone : ${link}`)}`} target="_blank" rel="noopener"
        className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-600 px-4 text-lg font-bold text-white shadow-card">
        💬 Envoyer ce lien sur WhatsApp
      </a>
    </div>
  );
}
