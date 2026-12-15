import Link from "next/link";
import { AlertTriangle, CalendarClock, ChevronRight, Clock3, FileWarning, Landmark, Palette, ReceiptText, ShoppingCart, Wallet, Wrench } from "lucide-react";
import { attenteIds } from "@/lib/event-attente";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, todayISO } from "@/lib/dates";
import { canFollowTeam } from "@/lib/queries";
import { dueOf, remainingOf, type PurchaseInvoice } from "@/lib/purchase-status";
import { cn } from "@/lib/cn";
import { getLang } from "@/lib/lang";
import { L } from "@/lib/l10n";
import { statusLabel } from "@/lib/purchase-status";

type CardDef = { key: string; label: string; hint: string; n: number; href: string; icon: typeof Landmark };

/** Accueil de la direction : ce sur quoi agir. Chaque carte ouvre la liste déjà filtrée. Selon les droits de chacun. */
export async function ToAct({ s }: { s: Session }) {
  const fin = s.can("finance.view");
  const docs = fin || s.can("invoices.missing");
  const team = canFollowTeam(s);
  const ev = s.can("events.manage") || fin || s.isAdmin;
  const buy = s.can("purchases.validate") || s.can("purchases.manage");
  if (!docs && !team && !ev && !buy) return null;
  const supabase = await createClient();
  const lang = await getLang();
  const t = L(lang);
  const today = todayISO();
  const [bank, exps, days] = await Promise.all([
    fin ? supabase.from("bank_lines").select("id", { count: "exact", head: true }).eq("account", "banque").gt("debit", 0).eq("no_invoice", false).is("invoice_id", null).is("expense_id", null) : Promise.resolve({ count: 0 }),
    docs ? supabase.from("expenses").select("id, due_date, invoice_date, created_at, amount_mad, paid_mad, reconcile, invoice_path").limit(5000) : Promise.resolve({ data: [] }),
    team ? supabase.from("attendance_days").select("employee_id", { count: "exact", head: true }).gte("work_date", addDays(today, -31)).lt("work_date", today).not("first_in", "is", null).is("last_out", null) : Promise.resolve({ count: 0 }),
  ]);
  const [att, purch] = await Promise.all([
    ev ? attenteIds(supabase, fin) : Promise.resolve(null),
    buy ? supabase.from("purchase_requests").select("id", { count: "exact", head: true }).in("status", s.can("purchases.validate") ? ["demande", "validee"] : ["validee"]) : Promise.resolve({ count: 0 }),
  ]);
  const list = ((exps as { data: unknown[] | null }).data ?? []) as PurchaseInvoice[];
  const overdue = list.filter((e) => remainingOf(e) > 0 && e.reconcile !== "releve_attente" && dueOf(e) < today).length;
  const noDoc = list.filter((e) => !e.invoice_path).length;

  const cards: CardDef[] = [
    ...(att ? [
      { key: "proches", label: t("Événements des 7 prochains jours", "الحفلات ديال 7 أيام الجاية"), hint: t("Ouvrir la liste de la semaine", "شوفي اللائحة"), n: att.proches.length, href: "/evenements?periode=semaine", icon: CalendarClock },
      { key: "validations", label: t("Validations client attendues", "موافقة الزبون منتظرة"), hint: t("Design envoyé, pas encore accepté", "التصميم تصيفط وما زال ما تقبلش"), n: att.design.length, href: "/evenements?attente=design", icon: Palette },
      { key: "retard", label: t("Préparations en retard", "التحضير متأخر"), hint: t("Tâches dépassées ou matériel pas prêt à J-1", "مهام فاتت ولا العتاد ما واجدش"), n: att.retard.length, href: "/evenements?attente=retard", icon: Wrench },
      { key: "conflits", label: t("Dossiers en conflit de matériel", "ملفات فيها تعارض فالعتاد"), hint: t("Quantité manquante sur les 30 prochains jours", "خصاص فالكمية"), n: att.conflits.length, href: att.conflitWeek ? `/evenements?vue=planning&du=${att.conflitWeek}` : "/evenements?vue=planning", icon: AlertTriangle },
      ...(fin ? [{ key: "soldes", label: t("Soldes clients à relancer", "الزبناء لي باقي عليهم"), hint: t("Événement passé ou proche, pas tout encaissé", "الحفلة دازت ولا قربات"), n: att.soldes.length, href: "/evenements?attente=solde&periode=tout", icon: Wallet }] : []),
    ] : []),
    ...(buy ? [{ key: "achats", label: t("Achats à faire", "مشتريات خاصها تتدار"), hint: t("Demandes à valider ou à commander", "طلبات للموافقة ولا للشراء"), n: (purch as { count: number | null }).count ?? 0, href: s.can("purchases.validate") ? "/achats?vue=valider" : "/achats?vue=commander", icon: ShoppingCart }] : []),
    ...(fin ? [{ key: "rappro", label: t("Opérations bancaires à rapprocher", "عمليات البنك باش تربطيها"), hint: t("Relier chaque sortie du relevé à sa facture", "ربطي كل خروج فالكشف مع الفاتورة ديالو"), n: (bank as { count: number | null }).count ?? 0, href: "/banque/rapprochement", icon: Landmark }] : []),
    ...(fin ? [{ key: "echues", label: t("Factures échues", "فواتير فات الأجل ديالها"), hint: t("Fournisseurs à payer, échéance passée", "الموردين لي خاصهم يتخلصو"), n: overdue, href: `/factures-achat?annee=tout&f_statut=${encodeURIComponent(statusLabel("echue", lang))}`, icon: ReceiptText }] : []),
    ...(docs ? [{ key: "docs", label: t("Justificatifs manquants", "وثائق ناقصة"), hint: t("Factures d'achat sans photo ni PDF", "فواتير الشراء بلا صورة ولا PDF"), n: noDoc, href: `/factures-achat?annee=tout&f_document=${encodeURIComponent(t("Manquant", "ناقصة"))}`, icon: FileWarning }] : []),
    ...(team ? [{ key: "heures", label: t("Heures à valider", "ساعات خاصها تتأكد"), hint: t("Journées sans départ pointé", "أيام بلا تسجيل الخروج"), n: (days as { count: number | null }).count ?? 0, href: "/pointage?vue=a-valider", icon: Clock3 }] : []),
  ];
  return (
    <section aria-labelledby="a-traiter" className="space-y-2.5">
      <h2 id="a-traiter" className="flex items-center gap-2 text-lg font-bold"><span aria-hidden className="brass-rule" /> {t("À traiter", "خاصو يتدار")}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.filter((c) => c.n > 0).map((c) => (
          <Link key={c.key} href={c.href} className={cn("group flex min-h-24 items-center gap-4 rounded-2xl bg-paper p-4 shadow-card ring-1 transition hover:shadow-pop", c.n ? "ring-line" : "ring-line opacity-80")}>
            <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-xl", c.n ? "bg-brand-50 text-brand-700" : "bg-sage-50 text-sage-700")}><c.icon className="h-6 w-6" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2">
                <span className={cn("num text-3xl font-bold leading-none", c.n ? "text-ink" : "text-sage-700")}>{c.n}</span>
                {!c.n && <span className="text-sm font-semibold text-sage-700">✓ {t("À jour", "كلشي مزيان")}</span>}
              </span>
              <span className="mt-1 block font-semibold leading-tight">{c.label}</span>
              <span className="block text-sm text-ink-500">{c.hint}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-ink-300 rtl:rotate-180" aria-hidden />
          </Link>
        ))}
      </div>
      {cards.some((c) => !c.n) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sage-700">
          <span className="font-semibold">✓ {t("À jour", "كلشي مزيان")} :</span>
          {cards.filter((c) => !c.n).map((c) => <Link key={c.key} href={c.href} className="text-ink-500 underline-offset-2 hover:underline">{c.label}</Link>)}
        </p>
      )}
    </section>
  );
}
