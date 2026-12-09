"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, House, RotateCw } from "lucide-react";

const KEY = "bo-nav";
const read = (): string[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
const write = (v: string[]) => { try { sessionStorage.setItem(KEY, JSON.stringify(v.slice(-40))); } catch { /* navigation privée */ } };
const isForm = (u: string) => /\/(modifier|nouveau|nouvelle)(\/|\?|$)/.test(u);
const pathOf = (u: string) => u.split("?")[0];

/**
 * « ← Retour » sur chaque écran de détail.
 * Ramène à l'écran d'où l'on vient (liste, calendrier, « Cette semaine »…) avec ses filtres,
 * en sautant les formulaires et les sous-pages de l'écran actuel. Sinon : l'écran parent.
 */
export function BackNav({ label, home = "/", homeLabel = "Accueil", restartLabel = "Recommencer" }: { label: string; home?: string; homeLabel?: string; restartLabel?: string }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const here = pathname + (search.toString() ? `?${search}` : "");

  useEffect(() => {
    const s = read();
    if (s[s.length - 1] !== here) write([...s, here]);
  }, [here]);

  const parts = pathname.split("/").filter(Boolean);
  const atHome = pathname === home;

  function back() {
    const s = read();
    const cur = pathOf(here);
    for (let i = s.length - 1; i >= 0; i--) {
      const u = s[i], p = pathOf(u);
      if (p === cur || isForm(u) || p.startsWith(cur + "/")) continue;
      write(s.slice(0, i + 1));
      router.push(u);
      return;
    }
    router.push(parts.length > 1 ? "/" + parts.slice(0, -1).join("/") : home);
  }

  if (atHome) return null;
  const btn = "inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-paper px-4 text-[15px] font-bold text-ink ring-1 ring-line-strong hover:bg-sand-100";
  return (
    <div className="sticky top-16 z-10 -mx-4 mb-4 flex flex-wrap gap-2 bg-ivory/90 px-4 py-2 backdrop-blur sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none print:hidden">
      {<button type="button" onClick={back} className={btn}><ArrowLeft className="h-5 w-5 rtl:rotate-180" /> {label}</button>}
      {<Link href={home} className={btn} aria-label={homeLabel}><House className="h-5 w-5" /> <span className="max-sm:sr-only">{homeLabel}</span></Link>}
      <button type="button" onClick={() => window.location.reload()} className={btn} aria-label={restartLabel}><RotateCw className="h-5 w-5" /> <span className="max-sm:sr-only">{restartLabel}</span></button>
    </div>
  );
}
