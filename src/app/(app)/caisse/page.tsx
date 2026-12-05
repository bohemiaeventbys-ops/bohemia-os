import Link from "next/link";
import { ArrowDownCircle, ArrowUpCircle, Bell, Calculator, Download, FileArchive, Paperclip } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { buttonClass } from "@/components/ui/button";
import { requireSession } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import { isValidISODate, todayISO, startOfMonth, formatDate } from "@/lib/dates";
import { INVOICE, KIND, STATUS_TONE, cashT, counterpart, dh, isTransfer, needsProof, type CashLine } from "@/lib/caisse";
import { loadRegisters, pickRegister } from "@/lib/caisse-server";
import { cn } from "@/lib/cn";
import { CashNav } from "./cash-nav";

export const metadata = { title: "Caisse espèces" };

export default async function CashPage({ searchParams }: { searchParams: Promise<{ caisse?: string; du?: string; au?: string; activite?: string; statut?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const lang = await getLang();
  const t = cashT(lang);
  const supabase = await createClient();
  const registers = await loadRegisters(supabase);
  const reg = pickRegister(registers, sp.caisse);
  const manager = s.can("finance.view");
  if (!reg) {
    return (
      <>
        <PageHeader title={t.title} />
        <Card><Empty title={t.noRegister} /></Card>
      </>
    );
  }
  const today = todayISO();
  const from = isValidISODate(sp.du) ? sp.du : startOfMonth(today);
  const to = isValidISODate(sp.au) ? sp.au : today;
  const activity = sp.activite && reg.activities.includes(sp.activite) ? sp.activite : null;

  const [{ data: all }, { data: bal }, { data: settings }, { data: due }] = await Promise.all([
    supabase.rpc("cash_journal", { p_register: reg.id, p_from: null, p_to: null }),
    supabase.rpc("cash_balance", { p_register: reg.id, p_until: null }),
    supabase.from("cash_settings").select("reminder_weekday, reminder_time").maybeSingle(),
    supabase.rpc("cash_invoices_due", { p_register: reg.id }),
  ]);
  const lines = ((all ?? []) as CashLine[]).map((l) => ({ ...l, amount: Number(l.amount) }));
  const inPeriod = lines.filter((l) => l.op_date >= from && l.op_date <= to && (!activity || l.activity === activity));
  const shown = sp.statut === "brouillon" ? inPeriod.filter((l) => l.status === "brouillon") : inPeriod;
  const posted = inPeriod.filter((l) => l.status === "definitif");
  const sum = (arr: CashLine[]) => arr.reduce((a, l) => a + l.amount, 0);
  const entries = posted.filter((l) => l.direction === "entree");
  const exits = posted.filter((l) => l.direction === "sortie");
  const toComplete = lines.filter(needsProof).length;
  const drafts = lines.filter((l) => l.status === "brouillon").length;
  const invoicesDue = ((due ?? []) as { invoice_status: string }[]).filter((d) => d.invoice_status !== "a_verifier").length;

  // Rappel de fin de semaine (jour et heure réglés dans les réglages, heure de Casablanca)
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Casablanca", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(now.find((p) => p.type === "weekday")!.value) + 1;
  const hm = `${now.find((p) => p.type === "hour")!.value}:${now.find((p) => p.type === "minute")!.value}`;
  const reminderNow = settings?.reminder_weekday && settings.reminder_time && wd === settings.reminder_weekday && hm >= String(settings.reminder_time).slice(0, 5) && invoicesDue > 0;

  const q = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams();
    if (registers.length > 1) p.set("caisse", reg.id);
    p.set("du", from); p.set("au", to);
    if (activity) p.set("activite", activity);
    for (const [k, v] of Object.entries(extra)) { if (v === null) p.delete(k); else p.set(k, v); }
    return `?${p.toString()}`;
  };

  return (
    <>
      <PageHeader title={t.title} subtitle={`${reg.company_name}${reg.activities.length > 1 ? ` · ${reg.activities.join(" + ")}` : ""}`} />
      <CashNav active="journal" lang={lang} manager={manager} registers={registers} current={reg} invoicesDue={invoicesDue} />

      {reminderNow && (
        <Link href="/caisse/factures" className="mb-4 flex items-center gap-3 rounded-2xl bg-ochre-100 px-4 py-3 text-ochre-800 ring-1 ring-ochre-200">
          <Bell className="h-5 w-5 shrink-0" /><span className="font-semibold">{t.reminderBanner}</span><span className="ms-auto text-sm underline">{t.open}</span>
        </Link>
      )}

      {/* Solde et gros boutons, pensés pour le téléphone */}
      <div className="mb-5 grid gap-3 sm:grid-cols-[1.3fr_1fr]">
        <div className="card flex flex-col justify-between gap-3 bg-butter/40 px-5 py-5">
          <p className="text-sm font-semibold text-ink-500">{t.balance}</p>
          <p className={cn("font-display text-5xl font-semibold tabular-nums", Number(bal) < 0 ? "text-clay-700" : "text-ink")} dir="ltr">{dh(Number(bal ?? 0))}</p>
          {reg.opening_date && <p className="text-xs text-ink-400">{t.opening} : <span dir="ltr">{dh(reg.opening_balance)}</span> ({formatDate(reg.opening_date)})</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Link href={`/caisse/nouveau?sens=entree&caisse=${reg.id}`} className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-sage-600 px-3 py-5 text-center text-lg font-bold text-white shadow-card active:scale-[0.98]">
            <ArrowDownCircle className="h-8 w-8" />{t.newEntry}
          </Link>
          <Link href={`/caisse/nouveau?sens=sortie&caisse=${reg.id}`} className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-clay-600 px-3 py-5 text-center text-lg font-bold text-white shadow-card active:scale-[0.98]">
            <ArrowUpCircle className="h-8 w-8" />{t.newExit}
          </Link>
          <Link href={`/caisse/comptage?caisse=${reg.id}`} className={buttonClass("secondary", "lg", "col-span-2")}><Calculator className="h-5 w-5" />{t.count}</Link>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t.entries} value={dh(sum(entries))} hint={sum(entries.filter((l) => isTransfer(l.kind))) ? `${t.ofWithdrawals} ${dh(sum(entries.filter((l) => isTransfer(l.kind))))}` : undefined} tone="text-sage-700" />
        <Stat label={t.exits} value={dh(sum(exits))} hint={sum(exits.filter((l) => isTransfer(l.kind))) ? `${t.ofDeposits} ${dh(sum(exits.filter((l) => isTransfer(l.kind))))}` : undefined} tone="text-clay-700" />
        <Link href="/caisse/factures"><Stat label={t.toComplete} value={String(toComplete + invoicesDue)} hint={`${toComplete} ${t.noProof} · ${invoicesDue} ${t.invoicesToGet}`} tone={toComplete + invoicesDue ? "text-clay-700" : "text-sage-700"} /></Link>
        <Link href={q({ statut: sp.statut === "brouillon" ? null : "brouillon" })}><Stat label={t.draft} value={String(drafts)} hint={t.notCounted} tone={drafts ? "text-ochre-700" : "text-ink"} /></Link>
      </div>

      <form className="mb-4 flex flex-wrap items-end gap-2 print:hidden" action="/caisse">
        {registers.length > 1 && <input type="hidden" name="caisse" value={reg.id} />}
        <label className="text-sm"><span className="label">{t.from}</span><input type="date" name="du" defaultValue={from} className="field h-11" /></label>
        <label className="text-sm"><span className="label">{t.to}</span><input type="date" name="au" defaultValue={to} className="field h-11" /></label>
        {reg.activities.length > 1 && (
          <label className="text-sm"><span className="label">{t.activity}</span>
            <select name="activite" defaultValue={activity ?? ""} className="field h-11 pe-8">
              <option value="">{t.all}</option>
              {reg.activities.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        )}
        <button className={buttonClass("subtle", "md")}>{t.show}</button>
        {manager && (
          <span className="ms-auto flex flex-wrap gap-2">
            <a href={`/caisse/export${q({})}`} className={buttonClass("secondary", "md")}><Download className="h-4 w-4" />{t.export}</a>
            <a href={`/caisse/pieces${q({})}`} className={buttonClass("secondary", "md")}><FileArchive className="h-4 w-4" />{t.zip}</a>
          </span>
        )}
      </form>

      <Card>
        {shown.length === 0 ? <Empty title={t.none} /> : (
          <ul className="divide-y divide-line">
            {shown.map((l) => (
              <li key={l.id}>
                <Link href={`/caisse/${l.id}`} className={cn("flex items-center gap-3 px-4 py-3 hover:bg-sand-50", l.status === "annule" && "opacity-50")}>
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", l.direction === "entree" ? "bg-sage-100 text-sage-700" : "bg-clay-100 text-clay-700")}>
                    {l.direction === "entree" ? <ArrowDownCircle className="h-5 w-5" /> : <ArrowUpCircle className="h-5 w-5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{l.motif}</span>
                    <span className="block truncate text-xs text-ink-400">
                      {formatDate(l.op_date)} · {lang === "ar" ? KIND[l.kind].ar : KIND[l.kind].fr}{counterpart(l) ? ` · ${counterpart(l)}` : ""}{l.activity && reg.activities.length > 1 ? ` · ${l.activity}` : ""} · {l.reference}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {l.status !== "definitif" && <Badge tone={STATUS_TONE[l.status]}>{l.status === "brouillon" ? t.draft : t.cancelled}</Badge>}
                      {l.invoice_status && l.invoice_status !== "recue" && <Badge tone={INVOICE[l.invoice_status].tone}>{lang === "ar" ? INVOICE[l.invoice_status].ar : INVOICE[l.invoice_status].fr}</Badge>}
                      {needsProof(l) && <Badge tone="clay">{t.missingProof}</Badge>}
                      {l.kind === "avance" && l.status === "definitif" && !l.advance_settled_at && <Badge tone="ochre">{t.advanceOpen}</Badge>}
                      {l.open_correction && <Badge tone="plum">{t.correctionPending}</Badge>}
                      {l.attachments > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-ink-400"><Paperclip className="h-3 w-3" />{l.attachments}</span>}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-end text-base font-bold tabular-nums", l.direction === "entree" ? "text-sage-700" : "text-clay-700")} dir="ltr">
                    {l.direction === "entree" ? "+" : "−"}{dh(l.amount)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone: string }) {
  return (
    <div className="card h-full px-4 py-3">
      <p className="text-xs font-semibold text-ink-500">{label}</p>
      <p className={cn("mt-1 text-xl font-bold tabular-nums", tone)} dir="ltr">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-ink-400">{hint}</p>}
    </div>
  );
}
