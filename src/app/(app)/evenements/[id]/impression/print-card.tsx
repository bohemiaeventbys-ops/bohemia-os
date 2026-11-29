import Link from "next/link";
import { FileText, MessageCircle, Pencil, Plus, Printer } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { signedUrls } from "@/lib/storage";
import { waLink } from "@/lib/suppliers";
import { PRINT_BUCKET, PRINT_STATUS, areaM2, fmtNum, type PrintFile, type PrintLine, type PrintOrder } from "@/lib/print";
import type { EventRow } from "@/lib/types";
import { PrintFiles } from "./print-files";
import { PrintStatusButton } from "./print-status";

/** « Impression » : commandes à l'imprimerie (BLM Print…) avec fichiers, mètres de vinyle et bon de commande. */
export async function PrintCard({ event, s }: { event: EventRow; s: Session }) {
  const supabase = await createClient();
  const canEdit = s.can("events.manage") || s.can("design.manage") || s.can("purchases.manage");
  const fin = s.can("finance.view");
  const { data: od, error } = await supabase.from("print_orders").select("*").eq("event_id", event.id).order("created_at");
  if (error) return null; // SQL « impression » pas encore installé
  const orders = (od ?? []) as PrintOrder[];
  const ids = orders.map((o) => o.id);
  const [{ data: ln }, { data: fl }, { data: sup }, { data: pr }] = ids.length ? await Promise.all([
    supabase.from("print_order_lines").select("*").in("order_id", ids).order("sort_order"),
    supabase.from("print_order_files").select("*").in("order_id", ids).order("created_at"),
    supabase.from("suppliers").select("id, name, contact_name, phone, whatsapp").in("id", orders.map((o) => o.supplier_id).filter((x): x is string => !!x)),
    fin ? supabase.from("print_order_prices").select("order_id, amount_mad").in("order_id", ids) : Promise.resolve({ data: [] }),
  ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const lines = (ln ?? []) as (PrintLine & { order_id: string })[];
  const files = (fl ?? []) as PrintFile[];
  const sups = new Map((sup ?? []).map((x) => [x.id as string, x as { id: string; name: string; contact_name: string | null; phone: string | null; whatsapp: string | null }]));
  const price = new Map((pr ?? []).map((p) => [p.order_id as string, p.amount_mad as number | null]));
  const urls = await signedUrls(supabase, PRINT_BUCKET, files.flatMap((f) => [f.path, f.preview_path]), 7 * 24 * 3600);
  const active = orders.filter((o) => o.status !== "annule");
  const meters = lines.filter((l) => active.some((o) => o.id === l.order_id)).reduce((a, l) => a + Number(l.meters ?? 0), 0);

  return (
    <Card>
      <CardHeader icon={<Printer />} tone="mist" title="Impression"
        subtitle={active.length ? `${active.length} commande(s)${meters ? ` · ${fmtNum(meters)} m de vinyle` : ""}` : "Vinyle, bâche, forex… à commander à l'imprimerie"}
        action={canEdit ? <Link href={`/evenements/${event.id}/impression/nouvelle`} className={buttonClass("primary", "md")}><Plus className="h-4 w-4" /> Commande</Link> : undefined} />
      {orders.length === 0 ? <p className="px-5 pb-5 text-sm text-ink-500">Aucune commande d&apos;impression.</p> : (
        <ul className="divide-y divide-line">
          {orders.map((o) => {
            const x = o.supplier_id ? sups.get(o.supplier_id) : undefined;
            const ls = lines.filter((l) => l.order_id === o.id);
            const fs = files.filter((f) => f.order_id === o.id);
            const m = ls.reduce((a, l) => a + Number(l.meters ?? 0), 0);
            const wa = waLink(x?.whatsapp ?? x?.phone);
            const text = [
              `Bonjour ${x?.contact_name ?? x?.name ?? ""},`.trim(),
              `Bon de commande ${o.number ?? ""} · Bohemia Events`,
              `Événement : ${event.name} (${formatDate(event.event_date)})`,
              o.needed_by ? `À livrer pour le ${formatDate(o.needed_by)}` : null,
              "",
              ...ls.map((l) => `• ${l.qty} × ${l.support}${l.width_cm && l.height_cm ? ` ${fmtNum(Number(l.width_cm))}×${fmtNum(Number(l.height_cm))} cm` : ""}${l.finish ? `, ${l.finish}` : ""}${l.meters ? ` (${fmtNum(Number(l.meters))} m)` : ""}${l.note ? ` : ${l.note}` : ""}`),
              m ? `Total vinyle : ${fmtNum(m)} m` : null,
              o.notes ? `\n${o.notes}` : null,
              fs.length ? `\nFichiers (liens valables 7 jours) :\n${fs.map((f) => `${f.name ?? "Fichier"} : ${urls.get(f.path) ?? ""}`).join("\n")}` : null,
              "\nMerci de confirmer le délai 🙏",
            ].filter((v) => v !== null).join("\n");
            return (
              <li key={o.id} className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{o.number} · {x?.name ?? "Imprimerie à choisir"}</span>
                    <span className="block text-sm text-ink-500">{[o.title, o.needed_by ? `pour le ${formatDate(o.needed_by)}` : null, m ? `${fmtNum(m)} m de vinyle` : null, fin && price.get(o.id) != null ? formatMAD(Number(price.get(o.id))) + " HT" : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Badge tone={PRINT_STATUS[o.status].tone}>{PRINT_STATUS[o.status].label}</Badge>
                </div>
                {ls.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {ls.map((l) => {
                      const a = areaM2(l);
                      return (
                        <li key={l.id} className="rounded-lg bg-sand-50 px-3 py-2">
                          <b>{l.qty} × {l.support}</b>{l.width_cm && l.height_cm ? ` · ${fmtNum(Number(l.width_cm))} × ${fmtNum(Number(l.height_cm))} cm` : ""}{l.finish ? ` · ${l.finish}` : ""}
                          <span className="text-ink-500">{a != null ? ` · ${fmtNum(a)} m²` : ""}{l.meters ? ` · ${fmtNum(Number(l.meters))} m de vinyle` : ""}{l.note ? ` · ${l.note}` : ""}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {fs.length > 0 && <PrintFiles eventId={event.id} files={fs.map((f) => ({ id: f.id, name: f.name, url: urls.get(f.path) ?? null, preview: f.preview_path ? urls.get(f.preview_path) ?? null : null }))} />}
                <div className="flex flex-wrap gap-2">
                  <Link href={`/evenements/${event.id}/impression/${o.id}/bon`} className={buttonClass("secondary", "md")}><FileText className="h-4 w-4" /> Bon de commande</Link>
                  {wa && <a href={`${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className={buttonClass("success", "md")}><MessageCircle className="h-4 w-4" /> Envoyer sur WhatsApp</a>}
                  {canEdit && <Link href={`/evenements/${event.id}/impression/${o.id}`} className={buttonClass("ghost", "md")}><Pencil className="h-4 w-4" /> Modifier</Link>}
                  {canEdit && <PrintStatusButton eventId={event.id} orderId={o.id} status={o.status} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
