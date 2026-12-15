import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NeedDate } from "@/components/events/need-date";
import { PrintButton } from "@/components/print-button";
import { formatDayLong, toLocalTime } from "@/lib/dates";
import type { Company } from "@/lib/clients";
import type { DatedEvent } from "@/lib/types";

export const metadata = { title: "Bon de livraison" };

/** Bon de livraison : ce qui part chez le client, sans aucun prix. Signé à la livraison. */
export default async function DeliveryNote({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSession();
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle<DatedEvent>();
  if (!e) notFound();
  if (!e.event_date) return <NeedDate id={id} what="le bon de livraison" />;
  const [{ data: co }, { data: lines }, { data: extras }] = await Promise.all([
    supabase.from("company_settings").select("*").single<Company>(),
    supabase.from("event_items").select("qty, note, stock_items(name, ref_code, code)").eq("event_id", id).order("created_at"),
    supabase.from("event_extras").select("label, qty, note").eq("event_id", id).order("sort_order"),
  ]);
  type L = { qty: number; note: string | null; stock_items: { name: string; ref_code?: string | null; code?: string | null } | null };
  const items = (lines ?? []) as unknown as L[];
  const number = `BL-${e.event_date.replaceAll("-", "").slice(2)}-${id.slice(0, 4).toUpperCase()}`;
  return (
    <div className="mx-auto max-w-3xl space-y-6 bg-paper p-6 print:p-0 sm:rounded-2xl sm:ring-1 sm:ring-line">
      <div className="flex justify-end print:hidden"><PrintButton /></div>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-bohemia.png" alt="Bohemia" className="h-14 w-auto" />
          <p className="mt-2 text-sm text-ink-600">{co?.legal_name ?? co?.company_name}{co?.address ? ` · ${co.address}` : ""}{co?.phone ? ` · ${co.phone}` : ""}</p>
          {co?.ice && <p className="text-xs text-ink-500">ICE {co.ice}</p>}
        </div>
        <div className="text-end">
          <h1 className="text-2xl font-bold">Bon de livraison</h1>
          <p className="num font-semibold">{number}</p>
          <p className="text-sm text-ink-500">{formatDayLong(e.event_date)}</p>
        </div>
      </header>
      <section className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
        <div><p className="text-xs font-bold uppercase tracking-wide text-ink-400">Client</p><p className="font-semibold">{e.client_name ?? "—"}</p></div>
        <div><p className="text-xs font-bold uppercase tracking-wide text-ink-400">Lieu de livraison</p><p className="font-semibold">{[e.address, e.city].filter(Boolean).join(", ") || "—"}</p>
          {e.delivery_at && <p className="text-sm">Livraison prévue : {toLocalTime(e.delivery_at)}</p>}</div>
        <div className="sm:col-span-2 print:col-span-2"><p className="text-xs font-bold uppercase tracking-wide text-ink-400">Événement</p><p className="font-semibold">{e.name}</p></div>
      </section>
      <table className="w-full border-collapse text-[15px]">
        <thead><tr className="border-b-2 border-charcoal text-start"><th className="py-2 text-start">Désignation</th><th className="py-2 text-start">Réf.</th><th className="w-20 py-2 text-end">Qté</th><th className="w-24 py-2 text-center">Reçu ✓</th></tr></thead>
        <tbody>
          {items.map((l, i) => (
            <tr key={i} className="border-b border-line"><td className="py-2">{l.stock_items?.name ?? "Article"}{l.note ? <span className="block text-xs text-ink-500">{l.note}</span> : null}</td><td className="num py-2 text-sm text-ink-500">{l.stock_items?.ref_code ?? l.stock_items?.code ?? ""}</td><td className="num py-2 text-end font-bold">{l.qty}</td><td className="py-2 text-center">☐</td></tr>
          ))}
          {(extras ?? []).map((x, i) => (
            <tr key={`x${i}`} className="border-b border-line"><td className="py-2">{x.label as string}{x.note ? <span className="block text-xs text-ink-500">{x.note as string}</span> : null}</td><td /><td className="num py-2 text-end font-bold">{Number(x.qty)}</td><td className="py-2 text-center">☐</td></tr>
          ))}
          {items.length + (extras ?? []).length === 0 && <tr><td colSpan={4} className="py-4 text-center text-ink-400">Aucun article réservé pour cet événement.</td></tr>}
        </tbody>
      </table>
      <section className="grid grid-cols-2 gap-6 pt-6">
        <div className="h-32 rounded-xl border border-line p-3 text-sm"><p className="font-semibold">Livré par (nom, signature)</p></div>
        <div className="h-32 rounded-xl border border-line p-3 text-sm"><p className="font-semibold">Reçu par le client (nom, signature, date)</p></div>
      </section>
      <p className="text-xs text-ink-400">Le matériel reste la propriété de Bohemia Events. Tout article manquant ou abîmé au retour sera signalé au client.</p>
    </div>
  );
}
