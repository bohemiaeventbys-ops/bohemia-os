import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, CheckCircle2, FileText, Lock, Mail, MapPin, Pencil, Phone, Plus, User } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { EVENT_STATUS, EVENT_TYPE } from "@/lib/labels";
import { INVOICE_KIND, INVOICE_STATUS, QUOTE_STATUS, type Client, type Invoice, type Quote } from "@/lib/clients";
import type { EventRow } from "@/lib/types";
import { ContactButtons } from "../../fournisseurs/contact-buttons";

export const metadata = { title: "Client" };

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requirePerm(["clients.manage", "events.manage", "finance.view", "quotes.make"]);
  const supabase = await createClient();
  const { data: c } = await supabase.from("clients").select("*").eq("id", id).maybeSingle<Client>();
  if (!c) notFound();
  const fin = s.can("finance.view");
  const doQuotes = fin || s.can("quotes.make");
  const [{ data: ev }, { data: qu }, { data: inv }] = await Promise.all([
    supabase.from("events").select("*").eq("client_id", id).order("event_date", { ascending: false, nullsFirst: true }),
    doQuotes ? supabase.from("quotes").select("*").eq("client_id", id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    fin ? supabase.from("invoices").select("*").eq("client_id", id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const events = (ev ?? []) as EventRow[];
  const quotes = (qu ?? []) as Quote[];
  const invoices = (inv ?? []) as Invoice[];
  const due = invoices.filter((i) => i.status !== "annulee").reduce((a, i) => a + Number(i.total_mad) - Number(i.paid_mad), 0);
  const today = todayISO();
  const upcoming = events.filter((e) => !e.event_date || e.event_date >= today).reverse();
  const past = events.filter((e) => e.event_date && e.event_date < today);
  const evIds = events.map((e) => e.id);
  const evName = new Map(events.map((e) => [e.id, e.name]));
  const invIds = new Set(invoices.map((i) => i.id));
  type Pay = { id: string; event_id: string | null; invoice_id: string | null; amount_mad: number; paid_on: string; method: string };
  const ors = [evIds.length ? `event_id.in.(${evIds.join(",")})` : null, invIds.size ? `invoice_id.in.(${[...invIds].join(",")})` : null].filter(Boolean).join(",");
  const { data: pay } = fin && ors ? await supabase.from("payments").select("id, event_id, invoice_id, amount_mad, paid_on, method").or(ors).order("paid_on", { ascending: false }) : { data: [] };
  const payments = ((pay ?? []) as Pay[]).filter((p) => (p.event_id && evIds.includes(p.event_id)) || (p.invoice_id && invIds.has(p.invoice_id)));
  // Reste à payer par événement : devis accepté − règlements (mêmes chiffres que la fiche événement)
  const restByEvent = events.map((e) => {
    const sold = quotes.filter((q) => q.event_id === e.id && q.status === "accepte").reduce((a, q) => a + Number(q.total_mad), 0);
    const got = payments.filter((p) => p.event_id === e.id).reduce((a, p) => a + Number(p.amount_mad), 0);
    return { e, sold, got, rest: sold - got };
  }).filter((r) => r.sold > 0);
  const { data: pr } = evIds.length ? await supabase.from("design_proofs").select("id, event_id, title, version, status, decided_at, created_at").in("event_id", evIds).neq("status", "annule").order("created_at", { ascending: false }) : { data: [] };
  const proofs = (pr ?? []) as { id: string; event_id: string; title: string; version: number; status: string; decided_at: string | null; created_at: string }[];
  const PROOF: Record<string, { label: string; tone: "sage" | "ochre" | "clay" }> = { valide: { label: "Validé", tone: "sage" }, a_valider: { label: "En attente du client", tone: "ochre" }, a_modifier: { label: "À modifier", tone: "clay" } };
  const evRow = (e: EventRow) => (
    <li key={e.id}>
      <Link href={`/evenements/${e.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-sand-50">
        <span className="min-w-0 flex-1"><span className="block font-semibold">{e.name}</span><span className="block text-sm text-ink-500">{e.event_date ? formatDate(e.event_date) : "Date à fixer"} · {EVENT_TYPE[e.event_type]}</span></span>
        <Badge tone={EVENT_STATUS[e.status].tone}>{EVENT_STATUS[e.status].label}</Badge>
      </Link>
    </li>
  );

  return (
    <>
      <PageHeader eyebrow={<Link href="/clients" className="hover:underline">Clients</Link>} title={c.name}
        subtitle={[c.kind === "entreprise" ? "Entreprise" : "Particulier", c.source ? `Connu par : ${c.source}` : null].filter(Boolean).join(" · ")}
        actions={<>
          <ContactButtons s={c} size="lg" />
          <ButtonLink href={`/clients/${id}/modifier`} variant="secondary" size="lg"><Pencil className="h-4 w-4" /> Modifier</ButtonLink>
        </>} />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader icon={<CalendarDays />} tone="rose" title="Ses événements" subtitle={`${events.length} événement(s)`}
              action={s.can("events.manage") && <ButtonLink href={`/evenements/nouveau?client=${id}`} size="sm" variant="secondary"><Plus className="h-4 w-4" /> Événement</ButtonLink>} />
            {events.length === 0 ? <Empty title="Pas encore d'événement." /> : (
              <>
                <p className="bg-sand-50 px-5 py-2 text-xs font-bold uppercase tracking-wide text-ink-500">À venir ({upcoming.length})</p>
                {upcoming.length ? <ul className="divide-y divide-line">{upcoming.map(evRow)}</ul> : <p className="px-5 py-3 text-sm text-ink-500">Rien de prévu.</p>}
                {past.length > 0 && <><p className="bg-sand-50 px-5 py-2 text-xs font-bold uppercase tracking-wide text-ink-500">Passés ({past.length})</p><ul className="divide-y divide-line">{past.map(evRow)}</ul></>}
              </>
            )}
          </Card>
          <Card>
            <CardHeader icon={<CheckCircle2 />} tone="sage" title="Validations du design" subtitle={proofs.length ? `${proofs.filter((p) => p.status === "a_valider").length} en attente` : "Aucune maquette envoyée"} />
            {proofs.length > 0 && (
              <ul className="divide-y divide-line">
                {proofs.slice(0, 12).map((p) => (
                  <li key={p.id}><Link href={`/evenements/${p.event_id}?section=design`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-sand-50">
                    <span className="min-w-0 flex-1"><span className="block font-semibold">{p.title} · v{p.version}</span><span className="block text-sm text-ink-500">{evName.get(p.event_id)}{p.decided_at ? ` · ${formatDate(p.decided_at.slice(0, 10))}` : ""}</span></span>
                    <Badge tone={PROOF[p.status]?.tone ?? "ochre"}>{PROOF[p.status]?.label ?? p.status}</Badge>
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
          {doQuotes && (
            <Card>
              <CardHeader icon={<FileText />} tone="ink" title={fin ? "Devis et factures" : "Devis"} subtitle="Confidentiel" />
              {quotes.length + invoices.length === 0 ? <Empty title="Aucun document." /> : (
                <ul className="divide-y divide-line">
                  {quotes.map((q) => (
                    <li key={q.id}><Link href={`/devis/${q.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-sand-50">
                      <span className="min-w-0 flex-1"><span className="block font-semibold">Devis {q.number}</span><span className="block text-sm text-ink-500">{q.title} · {formatDate(q.issue_date)}{q.event_id && evName.get(q.event_id) ? ` · ${evName.get(q.event_id)}` : ""}</span></span>
                      <span className="font-semibold tabular-nums">{formatMAD(q.total_mad)}</span><Badge tone={QUOTE_STATUS[q.status].tone}>{QUOTE_STATUS[q.status].label}</Badge>
                    </Link></li>
                  ))}
                  {invoices.map((i) => (
                    <li key={i.id}><Link href={`/factures/${i.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-sand-50">
                      <span className="min-w-0 flex-1"><span className="block font-semibold">{INVOICE_KIND[i.kind]} {i.number}</span><span className="block text-sm text-ink-500">{formatDate(i.issue_date)}{i.event_id && evName.get(i.event_id) ? ` · ${evName.get(i.event_id)}` : ""}</span></span>
                      <span className="font-semibold tabular-nums">{formatMAD(i.total_mad)}</span><Badge tone={INVOICE_STATUS[i.status].tone}>{INVOICE_STATUS[i.status].label}</Badge>
                    </Link></li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Coordonnées" />
            <CardBody className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <Link href={`/appels/nouveau?client=${c.id}`} className="flex min-h-12 items-center justify-center rounded-xl bg-teal-600 font-bold text-white">📞 Noter un appel</Link>
                <Link href={`/appels/nouveau?type=rappel&client=${c.id}`} className="flex min-h-12 items-center justify-center rounded-xl bg-plum-600 font-bold text-white">⏰ À rappeler</Link>
              </div>
              {c.contact_name && <p className="flex gap-2"><User className="h-4 w-4 text-ink-300" />{c.contact_name}</p>}
              {c.phone && <p className="flex gap-2 tabular-nums"><Phone className="h-4 w-4 text-ink-300" />{c.phone}</p>}
              {c.email && <p className="flex gap-2"><Mail className="h-4 w-4 text-ink-300" /><span>{c.email}</span></p>}
              {(c.address || c.city) && <p className="flex gap-2"><MapPin className="h-4 w-4 text-ink-300" />{[c.address, c.city].filter(Boolean).join(", ")}</p>}
              {c.ice && <p><span className="text-ink-400">ICE :</span> {c.ice}</p>}
              {c.notes && <p className="whitespace-pre-line rounded-xl bg-sand-50 p-3 text-ink-600">{c.notes}</p>}
            </CardBody>
          </Card>
          {fin && (restByEvent.length > 0 || payments.length > 0 || invoices.length > 0) && (
            <Card className="border-ochre-200">
              <CardHeader icon={<Lock />} tone="ochre" title="Paiements" subtitle="Confidentiel" />
              <CardBody className="space-y-3 text-sm">
                {invoices.length > 0 && <p className="flex justify-between"><span className="text-ink-500">Reste sur factures</span><b className={`num ${due > 0 ? "text-clay-700" : "text-sage-700"}`}>{formatMAD(Math.max(due, 0))}</b></p>}
                {restByEvent.map((r) => (
                  <Link key={r.e.id} href={`/evenements/${r.e.id}?section=paiements`} className="block rounded-xl bg-sand-50 p-3 hover:bg-sand-100">
                    <span className="block font-semibold">{r.e.name}</span>
                    <span className="num block text-xs text-ink-500">Devis {formatMAD(r.sold)} · encaissé {formatMAD(r.got)}</span>
                    <span className={`num block font-bold ${r.rest > 0 ? "text-clay-700" : "text-sage-700"}`}>{r.rest > 0 ? `Reste à payer ${formatMAD(r.rest)}` : "Soldé"}</span>
                  </Link>
                ))}
                {payments.length > 0 && (
                  <ul className="divide-y divide-line">
                    {payments.slice(0, 10).map((p) => <li key={p.id} className="flex justify-between gap-2 py-1.5"><span className="text-ink-500">{formatDate(p.paid_on)} · {p.method}{p.event_id && evName.get(p.event_id) ? ` · ${evName.get(p.event_id)}` : ""}</span><b className="num">{formatMAD(p.amount_mad)}</b></li>)}
                  </ul>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
