"use client";

import { useMemo, useState } from "react";
import { Cake, Check, Handshake, PartyPopper, Search, UserPlus, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { createDraftEvent } from "../actions";

type ClientLite = { id: string; name: string; phone: string | null; whatsapp: string | null; city: string | null };
type Person = { id: string; name: string };

const TYPES = {
  events: [["mariage", "Mariage"], ["corporate", "Corporate"], ["baby_shower", "Baby shower"], ["bapteme", "Baptême"], ["ramadan", "Ramadan"], ["stand", "Stand"], ["ohmybox", "OHMYBOX"], ["autre", "Autre"]],
  birthdays: [["anniversaire", "Anniversaire"], ["baby_shower", "Baby shower"], ["bapteme", "Baptême"], ["autre", "Autre"]],
  collab: [["autre", "Collaboration influenceuse"]],
} as const;
const norm = (v: string | null | undefined) => (v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Création rapide : ce qu'on sait pendant l'appel, le reste se complète sur la fiche. */
export function QuickEventForm({ clients, people, me, presetClient, ar }: { clients: ClientLite[]; people: Person[]; me: string | null; presetClient?: string; ar: boolean }) {
  const L = (fr: string, a: string) => (ar ? a : fr);
  const [activity, setActivity] = useState<"events" | "birthdays" | "collab">("birthdays");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<ClientLite | null>(() => clients.find((c) => c.id === presetClient) ?? null);
  const [isNew, setIsNew] = useState(false);
  const [type, setType] = useState("anniversaire");
  const [status, setStatus] = useState("prospect");

  const matches = useMemo(() => {
    const t = norm(q.trim());
    const d = digits(q);
    if (t.length < 2 && d.length < 3) return [];
    return clients.filter((c) => (d.length >= 3 && [c.phone, c.whatsapp].some((p) => digits(p).includes(d))) || norm(c.name).includes(t)).slice(0, 8);
  }, [q, clients]);

  const chooseActivity = (a: "events" | "birthdays" | "collab") => { setActivity(a); setType(a === "birthdays" ? "anniversaire" : a === "collab" ? "autre" : "mariage"); };
  const collab = activity === "collab";

  return (
    <ActionForm action={createDraftEvent} className="space-y-6">
      <input type="hidden" name="activity" value={activity} />
      {/* 1. Activité */}
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink-600">{L("Activité", "النشاط")}</legend>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {([["birthdays", "Bohemia Birthdays", Cake], ["events", "Bohemia Events", PartyPopper], ["collab", "Collaboration", Handshake]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" onClick={() => chooseActivity(k)} aria-pressed={activity === k}
              className={cn("flex min-h-16 items-center justify-center gap-2 rounded-2xl border-2 px-3 text-base font-bold transition",
                activity === k ? "border-charcoal bg-charcoal text-white" : "border-line bg-paper text-ink hover:border-ink-300")}>
              <Icon className="h-5 w-5" aria-hidden /> {label}
            </button>
          ))}
        </div>
      </fieldset>

      {/* 2. Client */}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-ink-600">{collab ? L("Influenceuse", "المؤثرة") : L("Client", "الزبون")}</legend>
        {picked ? (
          <div className="flex items-center gap-3 rounded-2xl bg-sage-50 p-3 ring-1 ring-sage-200">
            <Check className="h-5 w-5 text-sage-700" aria-hidden />
            <div className="min-w-0 flex-1"><p className="font-bold">{picked.name}</p><p className="num text-sm text-ink-500">{picked.phone ?? picked.whatsapp ?? ""}{picked.city ? ` · ${picked.city}` : ""}</p></div>
            <input type="hidden" name="client_id" value={picked.id} />
            <button type="button" onClick={() => setPicked(null)} className="inline-flex min-h-11 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-ink-600 ring-1 ring-line hover:bg-sand-50"><X className="h-4 w-4" /> {L("Changer", "بدل")}</button>
          </div>
        ) : isNew ? (
          <div className="grid gap-3 rounded-2xl bg-sand-50 p-3 ring-1 ring-line sm:grid-cols-2">
            <Field label={L("Nom du client", "سمية الزبون")}><Input name="client_name" required autoFocus placeholder="Ex. Salma Benali" /></Field>
            <Field label={L("Téléphone", "الهاتف")}><Input name="client_phone" type="tel" inputMode="tel" placeholder="06 …" /></Field>
            <p className="text-sm text-ink-500 sm:col-span-2">{L("Si ce téléphone ou ce nom existe déjà, l'événement est relié à la fiche existante (pas de doublon).", "إلا كان هاد الرقم ولا الاسم موجود، كيتربط بالزبون لي كاين.")}</p>
            <button type="button" onClick={() => setIsNew(false)} className="justify-self-start text-sm font-semibold text-brand-700 underline">{L("Chercher un client existant", "قلب على زبون موجود")}</button>
          </div>
        ) : (
          <div className="space-y-2">
            <label className="relative block">
              <span className="sr-only">{L("Rechercher par nom ou téléphone", "قلب بالاسم ولا الهاتف")}</span>
              <Search className="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("Nom ou téléphone du client…", "الاسم ولا الهاتف…")} className="h-12 ps-10 text-base" autoFocus />
            </label>
            {matches.length > 0 && (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-paper ring-1 ring-line">
                {matches.map((c) => (
                  <li key={c.id}><button type="button" onClick={() => { setPicked(c); setQ(""); }} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-start hover:bg-sand-50">
                    <span className="font-semibold">{c.name}</span><span className="num text-sm text-ink-500">{c.phone ?? c.whatsapp ?? ""}</span>
                  </button></li>
                ))}
              </ul>
            )}
            {q.trim().length >= 2 && matches.length === 0 && <p className="text-sm text-ink-500">{L("Aucun client trouvé.", "ما لقينا حتى زبون.")}</p>}
            <button type="button" onClick={() => setIsNew(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-ink ring-1 ring-line hover:bg-sand-50"><UserPlus className="h-4 w-4" /> {L("Nouveau client", "زبون جديد")}</button>
            <p className="text-xs text-ink-400">{L("Le client peut aussi être choisi plus tard.", "تقدري تختاري الزبون من بعد.")}</p>
          </div>
        )}
      </fieldset>

      {/* 3. Ce qu'on sait déjà */}
      <div className="grid gap-4 sm:grid-cols-2">
        {collab ? <Field label="Instagram"><Input name="instagram" placeholder="@compte" /></Field> : <Field label={L("Type d'événement", "نوع الحفل")}>
          <Select name="event_type" value={type} onChange={(e) => setType(e.target.value)}>
            {TYPES[activity].map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>}
        {collab ? <Field label={L("Nom de la collab (facultatif)", "سمية التعاون")}><Input name="name" placeholder="Ex. Collab Ramadan @compte" /></Field> : type === "anniversaire"
          ? <Field label={L("Prénom de l'enfant (si connu)", "سمية الدري")}><Input name="child_name" placeholder="Ex. Lina" /></Field>
          : <Field label={L("Nom de l'événement (facultatif)", "سمية الحفل")}><Input name="name" placeholder={L("Ex. Mariage Salma et Karim", "")} /></Field>}
        <Field label={L("Date (si connue)", "التاريخ")}><Input type="date" name="event_date" /></Field>
        <Field label={L("Ville (si connue)", "المدينة")}><Input name="city" list="villes" placeholder="Casablanca" />
          <datalist id="villes">{["Casablanca", "Rabat", "Marrakech", "Mohammedia", "Bouskoura", "Tanger", "Agadir", "El Jadida"].map((v) => <option key={v} value={v} />)}</datalist>
        </Field>
        <Field label={L("Responsable (si déjà désigné)", "المسؤول")}>
          <Select name="manager_id" defaultValue={me ?? ""}><option value="">{L("Pas encore", "مازال")}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        </Field>
      </div>

      {/* 4. Où en est-on ? */}
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink-600">{L("Où en est le dossier ?", "فين وصل الملف؟")}</legend>
        <input type="hidden" name="status" value={status} />
        <div className="grid grid-cols-3 gap-2">
          {([["prospect", "Demande", "Le client se renseigne"], ["option", "Option", "Date bloquée, pas encore signé"], ["confirme", "Confirmé", "Accord du client"]] as const).map(([k, label, hint]) => (
            <button key={k} type="button" onClick={() => setStatus(k)} aria-pressed={status === k}
              className={cn("min-h-16 rounded-2xl border-2 px-2 py-2 text-center transition", status === k ? "border-charcoal bg-charcoal text-white" : "border-line bg-paper hover:border-ink-300")}>
              <span className="block font-bold">{label}</span><span className={cn("block text-xs", status === k ? "text-white/80" : "text-ink-500")}>{hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
        <SubmitButton size="lg" className="w-full sm:w-auto">{L("Enregistrer en brouillon", "سجل كمسودة")}</SubmitButton>
        <p className="text-sm text-ink-500">{collab ? L("Paiement, contrat et photos se complètent ensuite sur la fiche.", "الخلاص والعقد والتصاور من بعد.") : L("Lieu, horaires, brief, design et devis se complètent ensuite sur la fiche.", "الباقي كيتكمل فالبطاقة.")}</p>
      </div>
    </ActionForm>
  );
}
