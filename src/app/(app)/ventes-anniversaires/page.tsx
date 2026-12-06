import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatDayShort, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { eventCalc } from "@/lib/calc";
import { saveBirthdaySale } from "./actions";

export const metadata = { title: "Ventes anniversaires" };
export const dynamic = "force-dynamic";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Total du devis (hors formule) + avance → devis, reliquat, bénéfice si les coûts sont connus. Propriétaire seule. */
export default async function BirthdaySales() {
  await requirePerm("finance.view");
  const supabase = await createClient();
  const today = todayISO();
  const { data: evs } = await supabase.from("events").select("id, name, event_date, child_name, client_id, status")
    .neq("status", "annule").gte("event_date", addDays(today, -120)).order("event_date");
  const list = (evs ?? []).filter((e) => e.child_name || /anniv/i.test(e.name as string));
  const ids = list.map((e) => e.id as string);
  const { data: quotes } = ids.length
    ? await supabase.from("quotes").select("id, event_id, number, created_at").eq("status", "accepte").in("event_id", ids).order("created_at", { ascending: false })
    : { data: [] };
  const quoteOf = new Map<string, { id: string; number: string }>();
  for (const q of quotes ?? []) if (!quoteOf.has(q.event_id as string)) quoteOf.set(q.event_id as string, { id: q.id as string, number: q.number as string });
  const calcs = new Map(await Promise.all(list.map(async (e) => [e.id as string, await eventCalc(supabase, e.id as string, (e.client_id as string | null) ?? null)] as const)));

  // Totaux par mois (date de l'événement)
  const months = new Map<string, { sold: number; paid: number; rest: number; profit: number; withCost: number; n: number }>();
  for (const e of list) {
    const c = calcs.get(e.id as string)!;
    if (c.soldTTC <= 0) continue;
    const k = (e.event_date as string).slice(0, 7);
    const m = months.get(k) ?? { sold: 0, paid: 0, rest: 0, profit: 0, withCost: 0, n: 0 };
    m.sold += c.soldTTC; m.paid += c.received; m.rest += c.remaining; m.n += 1;
    if (c.costTTC > 0) { m.profit += c.margin; m.withCost += 1; }
    months.set(k, m);
  }
  const thisMonth = today.slice(0, 7);

  return (
    <>
      <PageHeader title="🎂 Ventes anniversaires" subtitle="Total et avance → devis, reste à payer, et bénéfice quand les coûts sont saisis. Visible par vous seule." />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[...months.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, m]) => (
          <div key={k} className={`rounded-2xl p-4 ring-2 ${k === thisMonth ? "bg-teal-50 ring-teal-300" : "bg-paper ring-line"}`}>
            <p className="text-sm font-bold uppercase tracking-wide text-ink-500">{MONTHS[Number(k.slice(5)) - 1]} {k.slice(0, 4)}{k === thisMonth ? " · ce mois-ci" : ""} · {m.n} anniv.</p>
            <p className="mt-1 text-2xl font-bold text-teal-800">{formatMAD(m.sold)}</p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
              <p className="rounded-lg bg-sage-100 px-2 py-1 font-bold text-sage-800">Encaissé {formatMAD(m.paid)}</p>
              <p className="rounded-lg bg-rose-100 px-2 py-1 font-bold text-rose-800">Reste {formatMAD(m.rest)}</p>
            </div>
            {m.withCost > 0 && <p className="mt-2 text-sm font-bold text-plum-700">Bénéfice ({m.withCost} avec coûts) : {formatMAD(m.profit)}</p>}
          </div>
        ))}
      </div>

      <Card>
        <ul className="divide-y-2 divide-line">
          {list.map((e) => {
            const c = calcs.get(e.id as string)!;
            const q = quoteOf.get(e.id as string);
            const has = c.soldTTC > 0;
            return (
              <li key={e.id as string} className={`space-y-3 px-4 py-4 ${has ? "" : "bg-sand-50"}`}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <Link href={`/evenements/${e.id}`} className="text-lg font-bold underline-offset-4 hover:underline">{e.name as string}</Link>
                  <span className="text-sm text-ink-500">{formatDayShort(e.event_date as string)}{e.child_name ? ` · ${e.child_name}` : ""}</span>
                  {q && <Link href={`/devis/${q.id}`} className="rounded-full bg-plum-100 px-3 py-1 text-sm font-bold text-plum-700">📄 Devis {q.number}</Link>}
                </div>
                {has && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Box label="Total" value={formatMAD(c.soldTTC)} tone="bg-teal-100 text-teal-800" />
                    <Box label="Payé" value={formatMAD(c.received)} tone="bg-sage-100 text-sage-800" />
                    <Box label="Reliquat" value={formatMAD(c.remaining)} tone={c.remaining > 0 ? "bg-rose-100 text-rose-800" : "bg-sage-100 text-sage-800"} />
                    <Box label={c.costTTC > 0 ? `Bénéfice (coûts ${formatMAD(c.costTTC)})` : "Bénéfice"} value={c.costTTC > 0 ? formatMAD(c.margin) : "Coûts non saisis"} tone="bg-plum-100 text-plum-800" />
                  </div>
                )}
                <ActionForm action={saveBirthdaySale} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="event_id" value={e.id as string} />
                  <label className="text-sm font-bold">Total<input name="total" inputMode="decimal" required defaultValue={has ? c.soldTTC : ""} className="field mt-1 h-12 w-36 text-lg font-bold" /></label>
                  <label className="text-sm font-bold">Avance<input name="advance" inputMode="decimal" defaultValue={c.received || ""} className="field mt-1 h-12 w-32 text-lg" /></label>
                  <SubmitButton size="lg">{has ? "Modifier" : "OK"}</SubmitButton>
                </ActionForm>
              </li>
            );
          })}
          {!list.length && <li className="px-4 py-6 text-ink-400">Aucun anniversaire.</li>}
        </ul>
      </Card>
    </>
  );
}

function Box({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className={`rounded-xl px-3 py-2 ${tone}`}>
      <p className="text-xs font-bold uppercase tracking-wide opacity-80">{label}</p>
      <p className="text-lg font-bold">{value}</p>
    </div>
  );
}
