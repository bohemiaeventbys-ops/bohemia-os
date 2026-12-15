"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveCampaign, sendCampaign, unsubscribeContact } from "./actions";

export function UnsubButton({ id }: { id: string }) {
  const [p, start] = useTransition();
  const router = useRouter();
  return (
    <button type="button" disabled={p} onClick={() => { if (confirm("Désabonner ce contact ? Il ne recevra plus rien.")) start(async () => { await unsubscribeContact(id); router.refresh(); }); }}
      className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-clay-700">Désabonner</button>
  );
}

export function ApproveSend({ id, status, isTest, mailReady, canApprove }: { id: string; status: string; isTest: boolean; mailReady: boolean; canApprove: boolean }) {
  const [p, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  if (!canApprove) return status === "a_valider" ? <p className="rounded-xl bg-plum-50 p-3 text-sm font-semibold text-plum-700">En attente de validation par la direction.</p> : null;
  const approve = () => start(async () => { const r = await approveCampaign(id); setMsg(r.ok ? "Validée ✓" : r.error ?? "Erreur"); router.refresh(); });
  const send = () => {
    if (!confirm(isTest ? "Lancer la campagne de TEST ? Aucun e-mail ne partira : la liste est seulement calculée." : "Envoyer maintenant à tous les abonnés de la liste ?")) return;
    start(async () => {
      let r = await sendCampaign(id);
      while (r.ok && (r.remaining ?? 0) > 0) r = await sendCampaign(id);
      setMsg(r.ok ? (isTest ? "Test terminé : voir la liste ci-dessous." : "Envoi terminé.") : r.error ?? "Erreur");
      router.refresh();
    });
  };
  return (
    <div className="space-y-2">
      {(status === "brouillon" || status === "a_valider") && <button type="button" disabled={p} onClick={approve} className="min-h-14 w-full rounded-2xl bg-plum-600 text-lg font-bold text-white">✓ Valider cette newsletter</button>}
      {(status === "validee" || status === "envoi") && (
        <button type="button" disabled={p || (!isTest && !mailReady)} onClick={send} className="min-h-14 w-full rounded-2xl bg-rose-600 text-lg font-bold text-white disabled:opacity-50">
          {p ? "Envoi…" : isTest ? "🧪 Lancer le test (aucun e-mail)" : status === "envoi" ? "Reprendre l'envoi" : "📨 Envoyer"}
        </button>
      )}
      {!isTest && !mailReady && (status === "validee" || status === "envoi") && <p className="text-sm text-clay-700">Le service d&apos;e-mail n&apos;est pas encore branché : l&apos;envoi réel sera possible dès qu&apos;il le sera.</p>}
      {msg && <p className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}
