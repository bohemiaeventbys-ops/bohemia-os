import Link from "next/link";
import type { Session } from "@/lib/auth";
import type { HubTile } from "@/lib/hubs";
import { toneTile } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

/** Page de rubrique : grosses cases colorées vers les pages existantes autorisées. */
export function HubPage({ title, subtitle, tiles, s }: { title: string; subtitle: string; tiles: HubTile[]; s: Session }) {
  const visible = tiles.filter((t) => t.show(s));
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-1 text-[15px] text-ink-500">{subtitle}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {visible.map((t) => (
          <Link key={t.key} href={t.href} className="flex min-h-32 flex-col gap-3 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line transition hover:ring-2 hover:ring-rose-300">
            <span className={cn("tile h-12 w-12 text-2xl", toneTile[t.tone])}>{t.emoji}</span>
            <span><b className="block text-[17px] leading-tight">{t.label}</b><span className="text-sm text-ink-500">{t.hint}</span></span>
          </Link>
        ))}
      </div>
    </div>
  );
}
