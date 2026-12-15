"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, FileWarning, FileText, X } from "lucide-react";
import { buttonClass } from "./button";

type Props = { url: string | null; isPdf: boolean; name: string; missingReason?: "aucun" | "introuvable"; lang?: "fr" | "ar" };
const tt = (lang: "fr" | "ar" | undefined) => (fr: string, ar: string) => (lang === "ar" ? ar : fr);

/** Vérifie que le document s'ouvre (lien expiré, fichier supprimé…) avant de l'afficher. */
function useReachable(url: string | null) {
  const [ok, setOk] = useState<boolean | null>(url ? null : false);
  useEffect(() => {
    if (!url) return;
    let gone = false;
    fetch(url, { method: "GET", headers: { Range: "bytes=0-0" } })
      .then((r) => { if (!gone) setOk(r.ok || r.status === 206); })
      .catch(() => { if (!gone) setOk(false); });
    return () => { gone = true; };
  }, [url]);
  return ok;
}

function Problem({ reason, url, lang }: { reason: "aucun" | "introuvable" | "erreur"; url: string | null; lang?: "fr" | "ar" }) {
  const t = tt(lang);
  const text = reason === "aucun"
    ? { t: t("Aucun document joint à cette facture", "ما كاينة حتى وثيقة مع هاد الفاتورة"), d: t("Ajoutez la photo ou le PDF de la facture : elle comptera alors comme justifiée.", "زيدي الصورة ولا PDF ديال الفاتورة.") }
    : reason === "introuvable"
      ? { t: t("Le fichier de cette facture est introuvable", "الملف ديال هاد الفاتورة ما لقيناهش"), d: t("Le document a été enregistré mais n'existe plus dans le stockage. Remplacez-le par une nouvelle photo ou un nouveau PDF.", "الوثيقة تسجلات ولكن ما بقاتش. بدليها بصورة ولا PDF جديد.") }
      : { t: t("Le document ne s'ouvre pas", "الوثيقة ما بغاتش تتحل"), d: t("Le lien a peut-être expiré ou le fichier est abîmé. Rechargez la page ; si le problème reste, ouvrez-le dans un nouvel onglet ou remplacez la pièce jointe.", "يمكن الرابط سالا ولا الملف خاسر. عاودي حلّي الصفحة؛ إلا بقا المشكل، حليها فنافذة جديدة ولا بدليها.") };
  return (
    <div role="alert" className="flex h-full min-h-48 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-clay-200 bg-clay-50 p-6 text-center">
      <FileWarning className="h-8 w-8 text-clay-700" aria-hidden />
      <p className="text-base font-bold text-clay-700">{text.t}</p>
      <p className="max-w-sm text-sm text-ink-500">{text.d}</p>
      {reason === "erreur" && url && <a href={url} target="_blank" rel="noreferrer" className={buttonClass("secondary", "md")}><ExternalLink className="h-4 w-4" /> {t("Ouvrir dans un nouvel onglet", "حلّها فنافذة جديدة")}</a>}
    </div>
  );
}

function Frame({ url, isPdf, name, tall, lang }: { url: string; isPdf: boolean; name: string; tall?: boolean; lang?: "fr" | "ar" }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <Problem reason="erreur" url={url} lang={lang} />;
  return isPdf
    ? <iframe src={`${url}#view=FitH`} title={`Document : ${name}`} className={`w-full rounded-2xl border border-line bg-paper ${tall ? "h-full" : "h-[70vh]"}`} />
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={url} alt={`Document : ${name}`} onError={() => setBroken(true)} className="mx-auto max-h-full w-auto max-w-full rounded-2xl border border-line bg-paper object-contain" />;
}

/** Ordinateur : le document original en grand. */
export function DocumentPane({ url, isPdf, name, missingReason, lang }: Props) {
  const ok = useReachable(url);
  const t = tt(lang);
  if (!url) return <Problem reason={missingReason ?? "aucun"} url={null} lang={lang} />;
  if (ok === false) return <Problem reason="erreur" url={url} lang={lang} />;
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="min-h-0 flex-1"><Frame url={url} isPdf={isPdf} name={name} tall lang={lang} /></div>
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-tap items-center gap-1.5 self-end text-sm font-semibold text-brand-700 hover:underline"><ExternalLink className="h-4 w-4" /> {t("Ouvrir dans un nouvel onglet", "حلّها فنافذة جديدة")}</a>
    </div>
  );
}

/** Téléphone : un bouton « Voir le document » qui ouvre l'aperçu en plein écran. */
export function DocumentButton({ url, isPdf, name, missingReason, lang }: Props) {
  const t = tt(lang);
  const [open, setOpen] = useState(false);
  const ok = useReachable(open ? url : null);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; document.removeEventListener("keydown", onKey); };
  }, [open]);
  if (!url) return <Problem reason={missingReason ?? "aucun"} url={null} lang={lang} />;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClass("primary", "lg", "w-full")}><FileText className="h-5 w-5" /> {t("Voir le document", "شوف الوثيقة")}</button>
      {/* Portail : l'aperçu passe au-dessus de tout (barre du haut, menu du bas) */}
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label={`Document : ${name}`} className="fixed inset-0 z-50 flex flex-col bg-charcoal">
          <div className="flex items-center gap-2 px-3 pb-2 pt-[max(env(safe-area-inset-top),12px)]">
            <p className="min-w-0 flex-1 truncate text-base font-bold text-white">{name}</p>
            <a href={url} target="_blank" rel="noreferrer" className="grid h-tap w-tap place-items-center rounded-xl bg-white/10 text-white" aria-label={t("Ouvrir dans un nouvel onglet", "حلّها فنافذة جديدة")}><ExternalLink className="h-5 w-5" /></a>
            <button type="button" onClick={() => setOpen(false)} className="flex h-tap items-center gap-1.5 rounded-xl bg-white px-4 font-bold text-charcoal"><X className="h-5 w-5" /> {t("Fermer", "سدّ")}</button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2 pb-[max(env(safe-area-inset-bottom),8px)]">
            {ok === false ? <Problem reason="erreur" url={url} lang={lang} /> : <Frame url={url} isPdf={isPdf} name={name} tall lang={lang} />}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
