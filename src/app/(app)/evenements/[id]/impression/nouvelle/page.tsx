import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { loadPrintSuppliers } from "@/lib/print-load";
import { PrintEditor } from "../print-editor";

export const metadata = { title: "Commande d'impression" };

export default async function NewPrintOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  if (!(s.can("events.manage") || s.can("design.manage") || s.can("purchases.manage"))) redirect(`/evenements/${id}`);
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("id, name, event_date").eq("id", id).maybeSingle();
  if (!e) notFound();
  const suppliers = await loadPrintSuppliers(supabase);
  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-semibold text-ink-500">{e.name} · {formatDate(e.event_date)}</p>
      <h1 className="mb-4 text-2xl font-bold tracking-tight sm:text-3xl">Commande d&apos;impression</h1>
      <PrintEditor eventId={id} suppliers={suppliers} fin={s.can("finance.view")} />
    </div>
  );
}
