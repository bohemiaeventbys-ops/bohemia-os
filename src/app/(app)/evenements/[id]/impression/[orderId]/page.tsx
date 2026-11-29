import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { signedUrls } from "@/lib/storage";
import { loadPrintSuppliers } from "@/lib/print-load";
import { PRINT_BUCKET, type PrintFile, type PrintLine, type PrintOrder } from "@/lib/print";
import { PrintEditor } from "../print-editor";
import { PrintFiles } from "../print-files";

export const metadata = { title: "Commande d'impression" };

export default async function EditPrintOrder({ params }: { params: Promise<{ id: string; orderId: string }> }) {
  const { id, orderId } = await params;
  const s = await requireSession();
  const canEdit = s.can("events.manage") || s.can("design.manage") || s.can("purchases.manage");
  if (!canEdit) redirect(`/evenements/${id}`);
  const fin = s.can("finance.view");
  const supabase = await createClient();
  const [{ data: e }, { data: o }] = await Promise.all([
    supabase.from("events").select("id, name, event_date").eq("id", id).maybeSingle(),
    supabase.from("print_orders").select("*").eq("id", orderId).eq("event_id", id).maybeSingle<PrintOrder>(),
  ]);
  if (!e || !o) notFound();
  const [{ data: ln }, { data: fl }, { data: pr }, suppliers] = await Promise.all([
    supabase.from("print_order_lines").select("*").eq("order_id", orderId).order("sort_order"),
    supabase.from("print_order_files").select("*").eq("order_id", orderId).order("created_at"),
    fin ? supabase.from("print_order_prices").select("amount_mad").eq("order_id", orderId).maybeSingle() : Promise.resolve({ data: null }),
    loadPrintSuppliers(supabase),
  ]);
  const files = (fl ?? []) as PrintFile[];
  const urls = await signedUrls(supabase, PRINT_BUCKET, files.flatMap((f) => [f.path, f.preview_path]));
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <p className="text-sm font-semibold text-ink-500">{e.name} · {formatDate(e.event_date)}</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Commande {o.number}</h1>
      </div>
      {files.length > 0 && <PrintFiles eventId={id} canEdit files={files.map((f) => ({ id: f.id, name: f.name, url: urls.get(f.path) ?? null, preview: f.preview_path ? urls.get(f.preview_path) ?? null : null }))} />}
      <PrintEditor eventId={id} orderId={orderId} suppliers={suppliers} fin={fin}
        initial={{ supplier_id: o.supplier_id, title: o.title, needed_by: o.needed_by, notes: o.notes, lines: (ln ?? []) as PrintLine[], amount: pr?.amount_mad ?? null }} />
    </div>
  );
}
