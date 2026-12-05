import Link from "next/link";
import { cn } from "@/lib/cn";
import type { CashRegister } from "@/lib/caisse";
import { cashT } from "@/lib/caisse";
import type { Lang } from "@/lib/i18n";

/** Onglets du module caisse + choix de la caisse (si plusieurs sociétés). */
export function CashNav({ active, lang, manager, registers, current, invoicesDue }: {
  active: "journal" | "comptage" | "factures" | "reglages"; lang: Lang; manager: boolean; registers: CashRegister[]; current: CashRegister | null; invoicesDue?: number;
}) {
  const t = cashT(lang);
  const q = current && registers.length > 1 ? `?caisse=${current.id}` : "";
  const items = [
    { key: "journal", label: t.journal, href: `/caisse${q}` },
    { key: "comptage", label: t.count, href: `/caisse/comptage${q}` },
    { key: "factures", label: t.invoices, href: `/caisse/factures${q}`, count: invoicesDue },
    ...(manager ? [{ key: "reglages", label: t.settings, href: `/caisse/reglages${q}` }] : []),
  ];
  return (
    <div className="mb-5 space-y-3 print:hidden">
      {registers.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {registers.map((r) => (
            <Link key={r.id} href={`/caisse?caisse=${r.id}`}
              className={cn("rounded-full px-4 py-2 text-sm font-semibold ring-1", r.id === current?.id ? "bg-olive-700 text-white ring-olive-700" : "bg-paper text-ink-600 ring-line hover:bg-sand-50")}>
              {r.company_name}
            </Link>
          ))}
        </div>
      )}
      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {items.map((it) => (
          <Link key={it.key} href={it.href}
            className={cn("shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold transition", active === it.key ? "bg-ink text-ivory" : "bg-paper text-ink-500 ring-1 ring-line hover:bg-sand-100")}>
            {it.label}
            {!!it.count && <span className="ms-1.5 rounded-full bg-clay-500 px-1.5 text-[11px] text-white">{it.count}</span>}
          </Link>
        ))}
      </div>
    </div>
  );
}
