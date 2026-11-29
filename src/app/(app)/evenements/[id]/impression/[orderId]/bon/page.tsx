import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { signedUrls } from "@/lib/storage";
import type { Company } from "@/lib/clients";
import { PRINT_BUCKET, areaM2, fmtNum, type PrintFile, type PrintLine, type PrintOrder } from "@/lib/print";
import type { EventRow } from "@/lib/types";
import { DocHeader, DocShell } from "../../../../../devis/doc";

export const metadata = { title: "Bon de commande" };

/** Bon de commande imprimable (A4 / PDF) pour l'imprimerie : supports, dimensions, mètres de vinyle, aperçu des fichiers. */
export default async function PrintOrderSheet({ params }: { params: Promise<{ id: string; orderId: string }> }) {
  const { id, orderId } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const [{ data: e }, { data: o }, { data: company }] = await Promise.all([
    supabase.from("events").select("*").eq("id", id).maybeSingle<EventRow>(),
    supabase.from("print_orders").select("*").eq("id", orderId).eq("event_id", id).maybeSingle<PrintOrder>(),
    supabase.from("company_settings").select("*").single<Company>(),
  ]);
  if (!e || !o) notFound();
  const [{ data: ln }, { data: fl }, { data: x }, { data: pr }] = await Promise.all([
    supabase.from("print_order_lines").select("*").eq("order_id", orderId).order("sort_order"),
    supabase.from("print_order_files").select("*").eq("order_id", orderId).order("created_at"),
    o.supplier_id ? supabase.from("suppliers").select("name, contact_name, phone, address").eq("id", o.supplier_id).maybeSingle() : Promise.resolve({ data: null }),
    s.can("finance.view") ? supabase.from("print_order_prices").select("amount_mad").eq("order_id", orderId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const lines = (ln ?? []) as PrintLine[];
  const files = (fl ?? []) as PrintFile[];
  const urls = await signedUrls(supabase, PRINT_BUCKET, files.map((f) => f.preview_path));
  const meters = lines.reduce((a, l) => a + Number(l.meters ?? 0), 0);
  const m2 = lines.reduce((a, l) => a + (areaM2(l) ?? 0), 0);

  return (
    <div>
      <div className="mx-auto mb-4 flex max-w-4xl items-center justify-between print:hidden">
        <Link href={`/evenements/${id}#impression`} className="link text-sm">← Retour à l&apos;événement</Link>
        <PrintButton />
      </div>
      <DocShell>
        <DocHeader company={company} kind="Bon de commande" number={o.number ?? ""} date={o.created_at.slice(0, 10)}
          extra={o.needed_by && <p className="font-semibold">À livrer pour le {formatDate(o.needed_by)}</p>} />
        <section className="grid gap-6 sm:grid-cols-2">
          <div className="rounded-xl bg-sand-50 p-4 print:border print:border-line">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Imprimerie</p>
            <p className="text-base font-semibold">{x?.name ?? "—"}</p>
            {x?.contact_name && <p>{x.contact_name}</p>}
            {x?.phone && <p>{x.phone}</p>}
            {x?.address && <p>{x.address}</p>}
          </div>
          <div className="rounded-xl bg-sand-50 p-4 print:border print:border-line">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Pour l&apos;événement</p>
            <p className="text-base font-semibold">{e.name}</p>
            <p>{formatDate(e.event_date)}</p>
          </div>
        </section>
        <section>
          {o.title && <p className="mb-2 text-lg font-semibold">{o.title}</p>}
          <table className="w-full">
            <thead>
              <tr className="border-b-2 border-ink text-left text-[11px] uppercase tracking-wider text-ink-500">
                <th className="py-2 pe-2">Support</th><th className="py-2 pe-2">Dimensions</th><th className="py-2 pe-2 text-right">Qté</th>
                <th className="py-2 pe-2 text-right">m²</th><th className="py-2 text-right">Mètres vinyle</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const a = areaM2(l);
                return (
                  <tr key={l.id} className="border-b border-line align-top">
                    <td className="py-2 pe-2"><b>{l.support}</b>{l.finish && <span className="block text-ink-500">{l.finish}</span>}{l.note && <span className="block text-ink-500">{l.note}</span>}</td>
                    <td className="py-2 pe-2 tabular-nums">{l.width_cm && l.height_cm ? `${fmtNum(Number(l.width_cm))} × ${fmtNum(Number(l.height_cm))} cm` : "—"}</td>
                    <td className="py-2 pe-2 text-right font-semibold tabular-nums">{l.qty}</td>
                    <td className="py-2 pe-2 text-right tabular-nums">{a != null ? fmtNum(a) : "—"}</td>
                    <td className="py-2 text-right font-semibold tabular-nums">{l.meters != null ? fmtNum(Number(l.meters)) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-bold"><td className="py-2" colSpan={3}>Total</td><td className="py-2 pe-2 text-right tabular-nums">{m2 ? fmtNum(m2) : "—"}</td><td className="py-2 text-right tabular-nums">{meters ? `${fmtNum(meters)} m` : "—"}</td></tr>
            </tfoot>
          </table>
          {pr?.amount_mad != null && <p className="mt-2 text-right">Prix convenu : <b>{formatMAD(Number(pr.amount_mad))} HT</b></p>}
        </section>
        {o.notes && <section><p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Consignes</p><p className="whitespace-pre-line">{o.notes}</p></section>}
        {files.length > 0 && (
          <section className="break-inside-avoid">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Fichiers à imprimer ({files.length})</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {files.map((f) => (
                <figure key={f.id} className="break-inside-avoid rounded-lg border border-line p-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {f.preview_path && urls.get(f.preview_path) ? <img src={urls.get(f.preview_path)} alt="" className="aspect-[4/3] w-full object-contain" /> : <div className="aspect-[4/3] w-full bg-sand-50" />}
                  <figcaption className="mt-1 truncate text-[11px]">{f.name}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}
        <section className="grid grid-cols-2 gap-6 pt-6 text-xs text-ink-500">
          <div className="h-20 rounded-lg border border-dashed border-line p-2">Pour Bohemia Events (signature)</div>
          <div className="h-20 rounded-lg border border-dashed border-line p-2">Pour l&apos;imprimerie : reçu le</div>
        </section>
      </DocShell>
    </div>
  );
}
