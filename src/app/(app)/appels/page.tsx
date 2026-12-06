import Link from "next/link";
import { PhoneCall, AlarmClock, Search, MessageCircle, CheckCircle2 } from "lucide-react";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { addDays, formatDate, formatDateTime, todayISO } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { TEMPLATE_LABEL, telLink, waLink } from "@/lib/whatsapp";
import type { Employee } from "@/lib/types";
import { findByPhone } from "./actions";
import { DoneButton } from "./done-button";

export const metadata = { title: "Appels & rappels" };
export const dynamic = "force-dynamic";

type Row = {
  id: string; kind: "appel" | "rappel" | "whatsapp"; client_id: string | null; event_id: string | null; phone: string | null; contact_name: string | null;
  need: string | null; agreed: string | null; next_action: string | null; due_at: string | null; owner_id: string | null; template: string | null;
  done_at: string | null; created_at: string;
};

export default async function CallsPage({ searchParams }: { searchParams: Promise<{ tel?: string }> }) {
  const sp = await searchParams;
  const s = await requirePerm(["finance.view", "quotes.make", "clients.manage", "events.manage"]);
  const supabase = await createClient();
  const [{ data: open }, { data: recent }, { data: staff }] = await Promise.all([
    supabase.from("client_followups").select("*").is("done_at", null).order("due_at", { ascending: true, nullsFirst: false }).limit(100),
    supabase.from("client_followups").select("*").not("done_at", "is", null).order("done_at", { ascending: false }).limit(30),
    supabase.from("employees").select("id, first_name, last_name").eq("status", "actif"),
  ]);
  const people = new Map(((staff ?? []) as Employee[]).map((e) => [e.id, e]));
  const ids = [...new Set([...(open ?? []), ...(recent ?? [])].flatMap((r) => [r.client_id, r.event_id]).filter(Boolean))] as string[];
  const [{ data: cl }, { data: ev }] = await Promise.all([
    ids.length ? supabase.from("clients").select("id, name").in("id", ids) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("events").select("id, name").in("id", ids) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map([...(cl ?? []), ...(ev ?? [])].map((x) => [x.id as string, x.name as string]));
  const matches = sp.tel ? await findByPhone(sp.tel) : [];
  const today = todayISO();
  const [{ data: toConfirm }, { data: pendingProofs }] = await Promise.all([
    supabase.from("events").select("id, name, event_date, client_name").gte("event_date", today).lte("event_date", addDays(today, 3))
      .is("delivery_confirmed_at", null).not("status", "in", "(annule,prospect,devis_envoye,cloture)").order("event_date"),
    supabase.from("design_proofs").select("id, title, version, event_id, created_at, events(name)").eq("status", "a_valider").order("created_at").limit(50),
  ]);
  const evName = (x: unknown) => ((Array.isArray(x) ? x[0] : x) as { name?: string } | null)?.name ?? "Événement";
  const now = new Date().toISOString();

  const Item = ({ r }: { r: Row }) => {
    const late = !r.done_at && r.due_at && r.due_at < now;
    const who = r.owner_id ? people.get(r.owner_id) : null;
    const title = (r.client_id && names.get(r.client_id)) || r.contact_name || r.phone || "Cliente";
    return (
      <li className={`flex flex-wrap items-start gap-3 px-5 py-4 ${late ? "bg-clay-50" : ""}`}>
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white ${r.kind === "whatsapp" ? "bg-sage-600" : r.kind === "rappel" ? "bg-plum-600" : "bg-teal-600"}`}>
          {r.kind === "whatsapp" ? <MessageCircle className="h-5 w-5" /> : r.kind === "rappel" ? <AlarmClock className="h-5 w-5" /> : <PhoneCall className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1 text-[15px]">
          <p className="font-bold">
            {r.client_id ? <Link href={`/clients/${r.client_id}`} className="underline-offset-2 hover:underline">{title}</Link> : title}
            {r.event_id && <> · <Link href={`/evenements/${r.event_id}`} className="font-semibold text-rose-700 hover:underline">{names.get(r.event_id) ?? "événement"}</Link></>}
          </p>
          {r.kind === "whatsapp" && <p className="text-sm text-ink-500">WhatsApp : {TEMPLATE_LABEL[r.template ?? ""] ?? r.template}</p>}
          {r.need && <p className="text-sm"><b>Besoin :</b> {r.need}</p>}
          {r.agreed && <p className="text-sm"><b>Convenu :</b> {r.agreed}</p>}
          {r.next_action && <p className="text-sm"><b>À faire :</b> {r.next_action}</p>}
          <p className={`text-sm ${late ? "font-bold text-clay-700" : "text-ink-500"}`}>
            {r.done_at ? `Fait le ${formatDateTime(r.done_at)}` : r.due_at ? `${late ? "En retard · " : ""}Pour le ${formatDateTime(r.due_at)}` : `Noté le ${formatDateTime(r.created_at)}`}
            {who && ` · ${fullName(who)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {r.phone && <a href={telLink(r.phone)} className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-teal-600 px-3 font-bold text-white"><PhoneCall className="h-4 w-4" /> Appeler</a>}
          {r.phone && <a href={waLink(r.phone, "")} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-sage-600 px-3 font-bold text-white"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
          <DoneButton id={r.id} done={!!r.done_at} />
        </div>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Appels & rappels</h1>
        <p className="mt-1 text-[15px] text-ink-500">Notez chaque appel. Les rappels apparaissent ici et sur le tableau de bord.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Link href="/appels/nouveau" className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl bg-teal-600 p-3 text-center text-lg font-bold text-white shadow-card"><PhoneCall className="h-7 w-7" /> Nouvel appel</Link>
        <Link href="/appels/nouveau?type=rappel" className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl bg-plum-600 p-3 text-center text-lg font-bold text-white shadow-card"><AlarmClock className="h-7 w-7" /> À rappeler</Link>
      </div>

      <form className="card flex flex-wrap items-center gap-2 p-4" action="/appels">
        <Search className="h-5 w-5 text-ink-400" />
        <input name="tel" type="tel" inputMode="tel" defaultValue={sp.tel ?? ""} placeholder="Retrouver une cliente : tapez son numéro" className="field h-12 min-w-0 flex-1 text-lg" />
        <button className="h-12 rounded-xl bg-olive-700 px-5 font-bold text-white">Chercher</button>
      </form>
      {sp.tel && (
        <Card>
          <CardHeader tone="mist" icon={<Search />} title={`Numéro ${sp.tel}`} subtitle={matches.length ? `${matches.length} fiche(s) trouvée(s)` : "Aucune fiche avec ce numéro"} />
          {matches.length ? (
            <ul className="divide-y divide-line">
              {matches.map((m) => (
                <li key={m.kind + m.id}>
                  <Link href={m.kind === "client" ? `/clients/${m.id}` : `/evenements/${m.id}`} className="flex items-center justify-between gap-3 px-5 py-4 text-[15px] hover:bg-sand-50">
                    <span><b>{m.label}</b>{m.sub && <span className="text-ink-500"> · {m.sub}</span>}{m.event_date && <span className="text-ink-500"> · {m.event_date.split("-").reverse().join("/")}</span>}</span>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold text-white ${m.kind === "client" ? "bg-rose-600" : "bg-mist-600"}`}>{m.kind === "client" ? "Fiche cliente" : "Événement"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <div className="p-5"><Link href={`/appels/nouveau?tel=${encodeURIComponent(sp.tel)}`} className="font-bold text-teal-700 underline">Noter un appel avec ce numéro</Link></div>}
        </Card>
      )}

      {(toConfirm ?? []).length > 0 && (
        <Card id="livraisons" className="scroll-mt-24">
          <CardHeader tone="mist" icon={<CheckCircle2 />} title="Livraisons à confirmer" subtitle="Événements des 3 prochains jours : créneau à confirmer avec la cliente" />
          <ul className="divide-y divide-line">
            {(toConfirm ?? []).map((e) => (
              <li key={e.id}><Link href={`/evenements/${e.id}#cliente`} className="flex flex-wrap items-center gap-2 px-5 py-3 hover:bg-sand-50">
                <span className="flex-1 font-semibold">{e.name}</span><span className="text-sm text-ink-500">{formatDate(e.event_date)}{e.client_name ? ` · ${e.client_name}` : ""}</span>
              </Link></li>
            ))}
          </ul>
        </Card>
      )}
      {(pendingProofs ?? []).length > 0 && (
        <Card id="designs" className="scroll-mt-24">
          <CardHeader tone="rose" icon={<MessageCircle />} title="Designs en attente de la cliente" subtitle="Relancer par WhatsApp depuis l'événement" />
          <ul className="divide-y divide-line">
            {(pendingProofs ?? []).map((d) => (
              <li key={d.id}><Link href={`/evenements/${d.event_id}#cliente`} className="flex flex-wrap items-center gap-2 px-5 py-3 hover:bg-sand-50">
                <span className="flex-1 font-semibold">{evName(d.events)} · {d.title} (v{d.version})</span><span className="text-sm text-ink-500">envoyé le {formatDate((d.created_at as string).slice(0, 10))}</span>
              </Link></li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader tone="plum" icon={<AlarmClock />} title="À faire" subtitle={(open ?? []).length ? `${(open ?? []).length} action(s)` : "Rien en attente"} />
        {(open ?? []).length ? <ul className="divide-y divide-line">{(open as Row[]).map((r) => <Item key={r.id} r={r} />)}</ul> : <Empty title="Aucun rappel en attente." />}
      </Card>
      <Card>
        <CardHeader tone="sage" icon={<CheckCircle2 />} title="Derniers échanges" />
        {(recent ?? []).length ? <ul className="divide-y divide-line">{(recent as Row[]).map((r) => <Item key={r.id} r={r} />)}</ul> : <Empty title="Pas encore d'appel noté." />}
      </Card>
      <p className="text-center text-xs text-ink-400">Aucun e-mail n&apos;est envoyé aux clientes depuis cette page. {s.employee.first_name}, vous appelez ou écrivez vous-même.</p>
    </div>
  );
}
