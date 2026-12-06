import Link from "next/link";
import { Mail, Users } from "lucide-react";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { formatDate, todayISO } from "@/lib/dates";
import { BRANDS, CONSENT_SOURCES, EVENT_TYPES_NL, NL_STATUS } from "@/lib/newsletter";
import { addContact, createCampaign } from "./actions";
import { UnsubButton } from "./buttons";

export const metadata = { title: "Newsletters" };
export const dynamic = "force-dynamic";

export default async function NewslettersPage({ searchParams }: { searchParams: Promise<{ vue?: string; ville?: string; type?: string; marque?: string }> }) {
  const sp = await searchParams;
  await requirePerm(["newsletter.edit", "newsletter.approve", "finance.view"]);
  const supabase = await createClient();
  const vue = sp.vue === "abonnes" ? "abonnes" : "campagnes";
  let cq = supabase.from("newsletter_contacts").select("*").order("created_at", { ascending: false }).limit(500);
  if (sp.ville) cq = cq.ilike("city", sp.ville);
  if (sp.type) cq = cq.contains("event_types", [sp.type]);
  if (sp.marque === "events" || sp.marque === "birthdays") cq = cq.contains("brands", [sp.marque]);
  const [{ data: contacts }, { data: campaigns }, { count: active }] = await Promise.all([
    cq,
    supabase.from("newsletter_campaigns").select("*").order("created_at", { ascending: false }).limit(100),
    supabase.from("newsletter_contacts").select("id", { count: "exact", head: true }).is("unsubscribed_at", null),
  ]);
  const tab = (v: string, label: string) => (
    <Link href={`/newsletters?vue=${v}`} className={`flex min-h-14 items-center justify-center rounded-2xl text-lg font-bold ${vue === v ? "bg-rose-600 text-white" : "bg-paper ring-1 ring-line"}`}>{label}</Link>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Newsletters</h1>
        <p className="mt-1 text-[15px] text-ink-500">Seul endroit d&apos;où partent des e-mails. Uniquement aux personnes qui ont donné leur accord. {active ?? 0} abonné(s) actif(s).</p>
      </div>
      <div className="grid grid-cols-2 gap-3">{tab("campagnes", "📨 Campagnes")}{tab("abonnes", "👥 Abonnés")}</div>

      {vue === "campagnes" ? (
        <>
          <Card>
            <CardHeader tone="rose" icon={<Mail />} title="Nouvelle newsletter" />
            <CardBody>
              <ActionForm action={createCampaign} className="flex flex-wrap items-end gap-3">
                <label className="min-w-0 flex-1"><span className="label">Nom</span><input name="title" className="field h-12" placeholder="Ex. Nouveautés printemps" /></label>
                <label><span className="label">Marque</span><select name="brand" className="field h-12"><option value="events">Bohemia Events</option><option value="birthdays">Bohemia Birthdays</option></select></label>
                <label className="flex h-12 items-center gap-2 text-sm"><input type="checkbox" name="is_test" className="h-5 w-5" /> Campagne de test</label>
                <SubmitButton size="lg">Créer</SubmitButton>
              </ActionForm>
            </CardBody>
          </Card>
          <Card>
            <CardHeader tone="plum" icon={<Mail />} title="Historique des campagnes" />
            {(campaigns ?? []).length ? (
              <ul className="divide-y divide-line">
                {(campaigns ?? []).map((k) => (
                  <li key={k.id}><Link href={`/newsletters/${k.id}`} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-sand-50">
                    <span className="min-w-0 flex-1"><b>{k.title}</b>{k.is_test && <span className="ms-2 rounded-full bg-mist-100 px-2 py-0.5 text-xs font-bold text-mist-700">TEST</span>}<span className="block text-sm text-ink-500">{BRANDS[k.brand as "events"]} · {k.sent_at ? `envoyée le ${formatDate(k.sent_at.slice(0, 10))} à ${k.recipients ?? 0} personne(s)` : `créée le ${formatDate(k.created_at.slice(0, 10))}`}</span></span>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${NL_STATUS[k.status].cls}`}>{NL_STATUS[k.status].label}</span>
                  </Link></li>
                ))}
              </ul>
            ) : <Empty title="Aucune campagne pour l'instant." />}
          </Card>
        </>
      ) : (
        <>
          <Card>
            <CardHeader tone="sage" icon={<Users />} title="Ajouter un abonné" subtitle="Seulement avec son accord. Une adresse vue sur un devis ou dans WhatsApp ne suffit pas." />
            <CardBody>
              <ActionForm action={addContact} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
                <label><span className="label">E-mail</span><input name="email" type="email" required className="field h-12" /></label>
                <label><span className="label">Prénom</span><input name="first_name" className="field h-12" /></label>
                <label><span className="label">Ville</span><input name="city" className="field h-12" placeholder="Casablanca" /></label>
                <fieldset><span className="label">Marques</span>
                  <div className="flex gap-3">{Object.entries(BRANDS).map(([k, v]) => <label key={k} className="flex h-12 items-center gap-2"><input type="checkbox" name={`brand_${k}`} defaultChecked className="h-5 w-5" />{v}</label>)}</div>
                </fieldset>
                <fieldset className="sm:col-span-2"><span className="label">Types d&apos;événement qui l&apos;intéressent</span>
                  <div className="flex flex-wrap gap-2">{Object.entries(EVENT_TYPES_NL).map(([k, v]) => <label key={k} className="flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm"><input type="checkbox" name="event_types" value={k} />{v}</label>)}</div>
                </fieldset>
                <div className="space-y-3 rounded-2xl bg-sage-50 p-3 ring-1 ring-sage-200 sm:col-span-2">
                  <label className="flex items-center gap-2 font-bold"><input type="checkbox" name="consent" className="h-6 w-6" /> La personne a donné son accord pour recevoir les newsletters</label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label><span className="label">Provenance de l&apos;accord</span><select name="consent_source" className="field h-12">{CONSENT_SOURCES.map((c) => <option key={c}>{c}</option>)}</select></label>
                    <label><span className="label">Date de l&apos;accord</span><input type="date" name="consent_date" defaultValue={todayISO()} className="field h-12" /></label>
                    <label className="sm:col-span-2"><span className="label">Si « Autre » : préciser</span><input name="consent_other" className="field h-12" /></label>
                  </div>
                </div>
                <SubmitButton size="lg" className="sm:col-span-2">Ajouter</SubmitButton>
              </ActionForm>
              <p className="mt-3 text-sm text-ink-500">Les clientes peuvent aussi s&apos;inscrire elles-mêmes : <a href="/newsletter/inscription" target="_blank" className="font-semibold underline">page d&apos;inscription</a>.</p>
            </CardBody>
          </Card>
          <form action="/newsletters" className="card flex flex-wrap items-end gap-2 p-4">
            <input type="hidden" name="vue" value="abonnes" />
            <label><span className="label">Ville</span><input name="ville" defaultValue={sp.ville ?? ""} className="field h-11 w-36" /></label>
            <label><span className="label">Type</span><select name="type" defaultValue={sp.type ?? ""} className="field h-11"><option value="">Tous</option>{Object.entries(EVENT_TYPES_NL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label><span className="label">Marque</span><select name="marque" defaultValue={sp.marque ?? ""} className="field h-11"><option value="">Les deux</option><option value="events">Bohemia Events</option><option value="birthdays">Bohemia Birthdays</option></select></label>
            <button className="h-11 rounded-xl bg-olive-700 px-4 font-bold text-white">Filtrer</button>
          </form>
          <Card>
            <CardHeader tone="mist" icon={<Users />} title={`Abonnés (${(contacts ?? []).length})`} />
            {(contacts ?? []).length ? (
              <ul className="divide-y divide-line">
                {(contacts ?? []).map((c) => (
                  <li key={c.id} className={`flex flex-wrap items-center gap-3 px-5 py-3 text-sm ${c.unsubscribed_at ? "opacity-60" : ""}`}>
                    <span className="min-w-0 flex-1">
                      <b>{c.email}</b>{c.first_name && ` · ${c.first_name}`}{c.city && ` · ${c.city}`}
                      <span className="block text-xs text-ink-500">Accord le {formatDate(c.consent_at.slice(0, 10))} · {c.consent_source} · {(c.brands as string[]).map((b) => BRANDS[b as "events"]).join(", ")}{(c.event_types as string[]).length ? ` · ${(c.event_types as string[]).map((t) => EVENT_TYPES_NL[t] ?? t).join(", ")}` : ""}</span>
                    </span>
                    {c.unsubscribed_at ? <span className="rounded-full bg-clay-100 px-2.5 py-1 text-xs font-bold text-clay-700">Désabonné le {formatDate(c.unsubscribed_at.slice(0, 10))}</span> : <UnsubButton id={c.id} />}
                  </li>
                ))}
              </ul>
            ) : <Empty title="Aucun abonné avec ces filtres." />}
          </Card>
        </>
      )}
    </div>
  );
}
