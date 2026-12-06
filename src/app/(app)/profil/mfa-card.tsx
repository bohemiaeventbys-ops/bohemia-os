"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { mfaConfirm, mfaRemove, mfaStart } from "./mfa-actions";

/** Double vérification (2FA) : mot de passe + code de l'application (Google Authenticator, Microsoft Authenticator…). */
export function MfaCard({ active, recommended }: { active: boolean; recommended: boolean }) {
  const [step, setStep] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <section id="double-verification" className="card scroll-mt-24">
      <div className="flex items-center gap-3 rounded-t-[0.95rem] border-b-2 border-sage-200 bg-sage-50 px-5 py-4">
        <ShieldCheck className="h-6 w-6 text-sage-700" />
        <div>
          <h2 className="font-bold">Double vérification</h2>
          <p className="text-sm text-ink-500">{active ? "Activée : un code est demandé à chaque connexion." : recommended ? "Conseillée pour votre compte (accès aux chiffres ou aux fiches)." : "Protège votre compte même si le mot de passe est connu."}</p>
        </div>
      </div>
      <div className="space-y-3 p-5">
        {active ? (
          <button type="button" disabled={pending} onClick={() => start(async () => { if (!window.confirm("Retirer la double vérification ?")) return; const r = await mfaRemove(); setMsg({ ok: r.ok, text: r.ok ? "Retirée." : r.error ?? "Erreur" }); router.refresh(); })}
            className="rounded-xl bg-clay-100 px-4 py-2.5 font-bold text-clay-700">Retirer la double vérification</button>
        ) : !step ? (
          <>
            <ol className="list-decimal space-y-1 ps-5 text-[15px] text-ink-600">
              <li>Installez « Google Authenticator » ou « Microsoft Authenticator » sur votre téléphone.</li>
              <li>Touchez le bouton ci-dessous puis scannez le carré avec l&apos;application.</li>
              <li>Tapez le code à 6 chiffres affiché.</li>
            </ol>
            <button type="button" disabled={pending} onClick={() => start(async () => { const r = await mfaStart(); if (r.ok) setStep(r); else setMsg({ ok: false, text: r.error }); })}
              className="h-12 w-full rounded-xl bg-olive-700 font-bold text-white">Activer la double vérification</button>
          </>
        ) : (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={step.qr} alt="QR code à scanner" className="mx-auto h-48 w-48 rounded-xl bg-white p-2 ring-1 ring-line" />
            <p className="text-center text-sm text-ink-500">Pas de caméra ? Clé à taper : <code className="select-all font-mono" data-testid="mfa-secret">{step.secret}</code></p>
            <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await mfaConfirm(step.id, code); setMsg({ ok: r.ok, text: r.ok ? "✅ Double vérification activée." : r.error ?? "Erreur" }); if (r.ok) { setStep(null); router.refresh(); } }); }} className="flex gap-2">
              <input value={code} onChange={(e) => setCode(e.target.value)} name="mfa-code" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" maxLength={7}
                className="h-12 flex-1 rounded-xl bg-paper px-3 text-center text-xl tracking-[0.3em] ring-1 ring-line" />
              <button disabled={pending} className="h-12 rounded-xl bg-olive-700 px-5 font-bold text-white">Valider</button>
            </form>
          </div>
        )}
        {msg && <p role="status" className={`rounded-xl px-3 py-2 text-[15px] font-semibold ${msg.ok ? "bg-sage-100 text-sage-800" : "bg-clay-100 text-clay-700"}`}>{msg.text}</p>}
      </div>
    </section>
  );
}
