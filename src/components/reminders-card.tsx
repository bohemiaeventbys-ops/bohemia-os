import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/auth";
import { addDays, todayISO } from "@/lib/dates";
import { cn } from "@/lib/cn";

const INACTIVE = "(annule,prospect,devis_envoye,cloture)";

/** Rappels du jour : relances clientes, designs en attente, livraisons à confirmer, retours incomplets, factures à réclamer. */
export async function RemindersCard({ s, hideEmpty = false }: { s: Session; hideEmpty?: boolean }) {
  const supabase = await createClient();
  const today = todayISO();
  const follow = s.can("finance.view") || s.can("quotes.make") || s.can("clients.manage") || s.can("events.manage");
  const design = follow || s.can("design.manage");
  const depot = s.can("stock.move") || s.can("stock.manage") || s.can("events.manage");
  const zero = Promise.resolve({ count: 0 });
  const [f, d, l, r, i] = await Promise.all([
    follow ? supabase.from("client_followups").select("id", { count: "exact", head: true }).is("done_at", null).lte("due_at", `${today}T23:59:59+01:00`) : zero,
    design ? supabase.from("design_proofs").select("id", { count: "exact", head: true }).eq("status", "a_valider") : zero,
    follow ? supabase.from("events").select("id", { count: "exact", head: true }).gte("event_date", today).lte("event_date", addDays(today, 3)).is("delivery_confirmed_at", null).not("status", "in", INACTIVE) : zero,
    depot ? supabase.from("event_items").select("id, events!inner(event_date)", { count: "exact", head: true }).eq("status", "charge").lt("events.event_date", today) : zero,
    supabase.from("staff_expenses").select("id", { count: "exact", head: true }).eq("invoice_status", "a_reclamer").neq("status", "refusee"),
  ]);
  const tiles = [
    follow && { n: f.count ?? 0, label: "Relances clientes", href: "/appels", emoji: "📞", tone: "bg-rose-50 ring-rose-200" },
    design && { n: d.count ?? 0, label: "Designs en attente", href: follow ? "/appels#designs" : "/evenements", emoji: "🎨", tone: "bg-plum-50 ring-plum-200" },
    follow && { n: l.count ?? 0, label: "Livraisons à confirmer", href: "/appels#livraisons", emoji: "🚚", tone: "bg-mist-50 ring-mist-200" },
    depot && { n: r.count ?? 0, label: "Retours incomplets", href: "/terrain?vue=depot", emoji: "📦", tone: "bg-ochre-50 ring-ochre-200" },
    { n: i.count ?? 0, label: "Factures à réclamer", href: "/depenses?vue=factures", emoji: "📮", tone: "bg-clay-50 ring-clay-200" },
  ].filter(Boolean) as { n: number; label: string; href: string; emoji: string; tone: string }[];
  if (hideEmpty && tiles.every((t) => t.n === 0)) return null;
  return (
    <section aria-label="Rappels" data-testid="rappels" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {tiles.map((t) => (
        <Link key={t.label} href={t.href} className={cn("flex flex-col gap-1 rounded-2xl px-3 py-3 ring-1 transition hover:-translate-y-0.5", t.tone, t.n === 0 && "opacity-60")}>
          <span className="text-xl">{t.emoji}</span>
          <span className="text-2xl font-bold tabular-nums">{t.n}</span>
          <span className="text-[13px] font-semibold leading-tight text-ink-600">{t.label}</span>
        </Link>
      ))}
    </section>
  );
}
