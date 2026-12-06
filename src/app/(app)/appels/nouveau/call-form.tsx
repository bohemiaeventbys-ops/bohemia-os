"use client";

import { useEffect, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { findByPhone, saveFollowup, type PhoneMatch } from "../actions";

/** Formulaire court : numéro (la fiche est retrouvée toute seule), besoin, convenu, prochaine action, échéance, responsable. */
export function CallForm({ kind, me, staff, preset, tomorrow }: {
  kind: "appel" | "rappel"; me: string; tomorrow: string;
  staff: { id: string; name: string }[];
  preset: { clientId: string | null; eventId: string | null; label: string | null; phone: string | null };
}) {
  const [phone, setPhone] = useState(preset.phone ?? "");
  const [matches, setMatches] = useState<PhoneMatch[]>([]);
  const [pick, setPick] = useState<{ clientId: string | null; eventId: string | null; label: string | null }>(preset);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 9) { setMatches([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      const m = await findByPhone(phone);
      setMatches(m);
      setSearching(false);
      // Une seule fiche cliente : on la choisit d'office
      if (!pick.clientId && !pick.eventId) {
        const c = m.filter((x) => x.kind === "client");
        if (c.length === 1) setPick({ clientId: c[0].id, eventId: null, label: c[0].label });
      }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);

  const big = "field h-12 text-lg";
  return (
    <ActionForm action={saveFollowup} className="card space-y-4 p-5">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="client_id" value={pick.clientId ?? ""} />
      <input type="hidden" name="event_id" value={pick.eventId ?? ""} />
      <label className="block">
        <span className="label">Numéro de la cliente</span>
        <input name="phone" type="tel" inputMode="tel" autoFocus={!preset.phone} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="06 12 34 56 78" className={big} />
      </label>
      {searching && <p className="text-sm text-ink-400">Recherche de la fiche…</p>}
      {pick.label ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-sage-100 px-4 py-3 text-sage-800">
          <p>✓ Fiche : <b>{pick.label}</b></p>
          <button type="button" className="text-sm underline" onClick={() => setPick({ clientId: null, eventId: null, label: null })}>Changer</button>
        </div>
      ) : matches.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Fiches trouvées avec ce numéro :</p>
          {matches.map((m) => (
            <button key={m.kind + m.id} type="button" onClick={() => setPick({ clientId: m.kind === "client" ? m.id : null, eventId: m.kind === "event" ? m.id : null, label: m.label })}
              className="flex w-full items-center justify-between rounded-xl border-2 border-line bg-paper px-4 py-3 text-left hover:border-rose-300">
              <span><b>{m.label}</b>{m.sub && ` · ${m.sub}`}</span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold text-white ${m.kind === "client" ? "bg-rose-600" : "bg-mist-600"}`}>{m.kind === "client" ? "Cliente" : "Événement"}</span>
            </button>
          ))}
        </div>
      ) : phone.replace(/\D/g, "").length >= 9 && !searching ? (
        <label className="block"><span className="label">Nom de la personne (nouvelle cliente)</span><input name="contact_name" className={big} placeholder="Ex. Salma" /></label>
      ) : null}

      {kind === "appel" && (
        <div className="grid grid-cols-2 gap-2">
          {(["entrant", "sortant"] as const).map((d) => (
            <label key={d} className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-line font-semibold has-[:checked]:border-teal-600 has-[:checked]:bg-teal-50">
              <input type="radio" name="direction" value={d} defaultChecked={d === "entrant"} className="sr-only" />{d === "entrant" ? "📲 Elle a appelé" : "📞 J'ai appelé"}
            </label>
          ))}
        </div>
      )}
      <label className="block"><span className="label">Besoin de la cliente</span><textarea name="need" rows={2} className="field text-base" placeholder="Ex. anniversaire 6 ans, thème Stitch, 20 enfants" /></label>
      <label className="block"><span className="label">Ce qui a été convenu</span><textarea name="agreed" rows={2} className="field text-base" placeholder="Ex. envoyer le devis demain" /></label>
      <label className="block"><span className="label">Prochaine action</span><input name="next_action" className={big} defaultValue={kind === "rappel" ? "Rappeler la cliente" : ""} placeholder="Ex. envoyer le devis" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="label">Pour le</span><input type="date" name="due_date" defaultValue={kind === "rappel" ? tomorrow : ""} className={big} /></label>
        <label className="block"><span className="label">À</span><input type="time" name="due_time" defaultValue="10:00" className={big} /></label>
      </div>
      <label className="block">
        <span className="label">Responsable</span>
        <select name="owner_id" defaultValue={me} className={big}>{staff.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </label>
      <SubmitButton size="lg" className="w-full text-lg">Enregistrer</SubmitButton>
    </ActionForm>
  );
}
