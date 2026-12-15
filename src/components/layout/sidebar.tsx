"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { NavItem } from "@/lib/navigation";
import { toneTile } from "@/components/ui/badge";
import { NavIcon } from "./icon";
import { useSearchParams } from "next/navigation";
import type { SubItem } from "@/lib/navigation";

function isActive(pathname: string, href: string, match?: string[]) {
  if (href === "/") return pathname === "/";
  return [href, ...(match ?? [])].some((h) => pathname === h || pathname.startsWith(h + "/"));
}

function Item({ item, pathname, badge }: { item: NavItem; pathname: string; badge?: number }) {
  const active = isActive(pathname, item.href, item.match);
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined}
      className={cn("group relative flex min-h-tap items-center gap-3 rounded-xl px-2.5 py-1.5 text-[14px] font-medium transition",
        active ? "bg-charcoal-700 text-white" : item.phase ? "text-white/40 hover:text-white/60" : "text-ivory/80 hover:bg-white/5 hover:text-white")}>
      {active && <span aria-hidden className="absolute inset-y-2 start-0 w-1 rounded-full bg-brass" />}
      <span className={cn("tile h-8 w-8 transition", item.phase ? "bg-white/5 text-white/40" : active ? "bg-brass text-charcoal" : "bg-white/5 text-brass-200 group-hover:bg-white/10")}>
        <NavIcon name={item.icon} className="h-[17px] w-[17px]" />
      </span>
      <span className="flex-1 truncate">{item.label}</span>
      {item.phase && <span className="rounded-full border border-white/20 px-1.5 text-[10px] text-white/50">P{item.phase}</span>}
      {!!badge && <span className="num rounded-full bg-clay-600 px-2 text-[11px] font-semibold leading-5 text-white">{badge > 99 ? "99+" : badge}</span>}
    </Link>
  );
}

export function Sidebar({ main, upcoming, bottom, unread }: { main: NavItem[]; upcoming: NavItem[]; bottom: NavItem[]; unread: number }) {
  const pathname = usePathname();
  return (
    <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 print:!hidden lg:flex flex-col bg-charcoal text-ivory">
      <Link href="/semaine" className="block px-6 pb-5 pt-7">
        <span className="flex items-baseline gap-2">
          <span className="font-display text-2xl font-semibold tracking-[0.14em] text-ivory">BOHEMIA</span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.3em] text-brass">OS</span>
        </span>
        <span aria-hidden className="brass-rule mt-2 block" />
      </Link>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {main.map((i, n) => (
          <div key={i.key}>
            {i.group && i.group !== main[n - 1]?.group && (
              <p className={cn("px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-brass-200/80", n === 0 ? "pt-1" : "pt-5")}>{i.group}</p>
            )}
            <Item item={i} pathname={pathname} />
          </div>
        ))}
        {upcoming.length > 0 && (
          <>
            <p className="px-3 pb-1.5 pt-6 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">Modules à venir</p>
            {upcoming.map((i) => <Item key={i.key} item={i} pathname={pathname} />)}
          </>
        )}
      </nav>
      <div className="space-y-0.5 border-t border-white/10 px-3 py-3">
        {bottom.map((i) => <Item key={i.key} item={i} pathname={pathname} badge={i.key === "notifications" ? unread : undefined} />)}
      </div>
    </aside>
  );
}

/** Nom de la page ouverte (barre du haut sur téléphone) : l'entrée du menu qui correspond à l'adresse. */
const PAGE_NAMES: [string, string, string][] = [
  ["/banque/rapprochement", "Rapprochement bancaire", "مطابقة البنك"], ["/factures-achat", "Factures d'achat", "فواتير الشراء"], ["/banque", "Banque", "البنك"], ["/caisse", "Caisse", "الصندوق"],
  ["/achats", "Dépenses et justificatifs", "المصاريف والوثائق"], ["/virements-recus", "Virements reçus", "التحويلات الواصلة"], ["/tva", "TVA", "TVA"], ["/devis", "Devis et factures", "العروض والفواتير"], ["/factures", "Factures", "الفواتير"],
  ["/pointage", "Pointage", "الحضور"], ["/paie", "Paie", "الأجور"], ["/equipe", "Membres de l'équipe", "أعضاء الفريق"], ["/profil", "Mon profil", "الحساب ديالي"], ["/notifications", "Notifications", "الإشعارات"], ["/parametres", "Paramètres", "الإعدادات"],
  ["/recherche", "Recherche", "البحث"],
];
export function CurrentPageName({ items, fallback, lang = "fr" }: { items: NavItem[]; fallback: string; lang?: "fr" | "ar" }) {
  const pathname = usePathname();
  const named = PAGE_NAMES.find(([p]) => pathname === p || pathname.startsWith(p + "/"));
  const hit = named ? null : items.find((i) => i.href !== "/" && isActive(pathname, i.href, i.match));
  return <span className="block truncate text-[17px] font-bold text-ink">{named ? named[lang === "ar" ? 2 : 1] : hit?.label ?? fallback}</span>;
}

/** Sur téléphone et tablette : grosse barre d'onglets en bas (4 raccourcis + « Plus »). */
export function MobileNav({ main, bottom, unread, moreLabel = "Plus", closeLabel = "Fermer", keepOrder = false }: { main: NavItem[]; bottom: NavItem[]; unread: number; moreLabel?: string; closeLabel?: string; keepOrder?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Glisser vers le bas pour fermer (poignée ou en-tête), sans gêner le défilement de la liste.
  const [drag, setDrag] = useState(0);
  const startY = useRef<number | null>(null);
  const onStart = (e: React.TouchEvent) => { startY.current = e.touches[0].clientY; };
  const onMove = (e: React.TouchEvent) => { if (startY.current !== null) setDrag(Math.max(0, e.touches[0].clientY - startY.current)); };
  const onEnd = () => { if (drag > 80) setOpen(false); setDrag(0); startY.current = null; };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open]);
  useEffect(() => { setOpen(false); }, [pathname]);
  const SHORT: Record<string, string> = { dashboard: "Accueil", "ma-journee": "Ma journée", calendrier: "Agenda", evenements: "Événements", taches: "Tâches", equipe: "Équipe", pointage: "Pointage", stock: "Stock", conges: "Congés", achats: "Achats", fournisseurs: "Fournisseurs", clients: "Clients", devis: "Devis", tva: "TVA" };
  const PRIORITY = ["accueil", "evenements", "clients", "comptabilite", "stock", "equipe", "vehicules", "documents", "parametres"];
  const rank = (k: string) => (PRIORITY.includes(k) ? PRIORITY.indexOf(k) : 99);
  const sorted = keepOrder ? main : [...main].sort((a, b) => rank(a.key) - rank(b.key));
  const visible = sorted.slice(0, 4);
  const rest = [...sorted.slice(4), ...bottom];
  const restActive = rest.some((i) => isActive(pathname, i.href, i.match));
  const tab = (i: NavItem, active: boolean) => (
    <>
      <span className={cn("tile h-9 w-9", active ? "bg-brass text-charcoal" : "text-ivory/75")}><NavIcon name={i.icon} className="h-5 w-5" /></span>
      <span className={cn("truncate", active && "font-bold text-white")}>{i.short ?? SHORT[i.key] ?? i.label}</span>
    </>
  );
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-x-0 bottom-0 flex max-h-[80dvh] flex-col rounded-t-3xl bg-ivory shadow-pop"
            style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: drag ? "none" : "transform .2s" }}
            onClick={(e) => e.stopPropagation()}>
            <div className="shrink-0 touch-none px-4 pb-2 pt-2" onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd}>
              <div className="mx-auto mb-2 h-1.5 w-12 rounded-full bg-line-strong" />
              <button type="button" onClick={() => setOpen(false)}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-charcoal text-base font-bold text-white shadow-card active:scale-[.98]">
                <X className="h-5 w-5" strokeWidth={2.5} /> {closeLabel}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 overflow-y-auto overscroll-contain px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-1">
              {rest.map((i) => (
                <Link key={i.key} href={i.href} onClick={() => setOpen(false)} className="relative flex flex-col items-center gap-1.5 rounded-2xl bg-paper px-2 py-3 text-xs font-semibold text-ink-600 ring-1 ring-line">
                  <span className={cn("tile h-11 w-11", toneTile[i.tone ?? "neutral"])}><NavIcon name={i.icon} className="h-6 w-6" /></span>
                  <span className="text-center leading-tight">{i.label}</span>
                  {i.key === "notifications" && unread > 0 && <span className="absolute end-3 top-2 rounded-full bg-clay-600 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex print:hidden bg-charcoal px-1 pb-[max(env(safe-area-inset-bottom),6px)] pt-1.5 lg:hidden">
        {visible.map((i) => (
          <Link key={i.key} href={i.href} className="flex min-h-tap min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium text-ivory/80">
            {tab(i, isActive(pathname, i.href, i.match))}
          </Link>
        ))}
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-tap min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium text-ivory/80">
          <span className={cn("tile h-9 w-9", restActive ? "bg-brass text-charcoal" : "text-ivory/75")}><Menu className="h-5 w-5" /></span>
          <span className={cn(restActive && "font-bold text-white")}>{moreLabel}</span>
        </button>
      </nav>
    </>
  );
}

/** Onglets de la rubrique ouverte (ex. Événements : Liste · Planning semaine · Calendrier · Terrain). */
export function RubriqueTabs({ rubriques }: { rubriques: (NavItem & { children: SubItem[] })[] }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const r = rubriques.find((x) => isActive(pathname, x.href.split("?")[0], x.match));
  if (!r || r.children.length < 2) return null;
  // La page la plus précise gagne (ex. « Étiquettes » /stock/etiquettes plutôt que « Articles » /stock/…)
  const score = (c: SubItem) => {
    const [path, query] = c.href.split("?");
    if (query && ![...new URLSearchParams(query)].every(([k, v]) => sp.get(k) === v)) return -1;
    const q = query ? 1000 : 0;
    if (pathname === path) return q + 500 + path.length;
    const m = (c.match ?? []).filter((x) => (x.endsWith("/") ? pathname.startsWith(x) : pathname === x || pathname.startsWith(x + "/"))).sort((a, b) => b.length - a.length)[0];
    return m ? q + m.length : -1;
  };
  const best = Math.max(...r.children.map(score));
  return (
    <nav aria-label={r.label} className="-mx-4 mb-4 overflow-x-auto px-4 print:hidden sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-1 rounded-xl border border-line bg-paper p-1">
        {r.children.map((c) => {
          const on = best > 0 && score(c) === best;
          return (
            <li key={c.href}><Link href={c.href} aria-current={on ? "page" : undefined}
              className={cn("inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold", on ? "bg-charcoal text-white" : "text-ink-500 hover:bg-sand-100 hover:text-ink")}>{c.label}</Link></li>
          );
        })}
      </ul>
    </nav>
  );
}
