import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { getLang } from "@/lib/lang";
import { loadSupplierPick } from "@/lib/supplier-pick";
import { SupplierPicker } from "../../supplier-picker";

export const metadata = { title: "Ajouter des prestataires" };

/** Choisir des prestataires et leurs articles pour un événement existant. */
export default async function PickSuppliers({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  if (!(s.can("events.manage") || s.can("suppliers.manage"))) redirect(`/evenements/${id}`);
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("id, name, event_date").eq("id", id).maybeSingle();
  if (!e) notFound();
  const fin = s.can("finance.view");
  const [pick, lang] = await Promise.all([loadSupplierPick(supabase, fin), getLang()]);
  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-semibold text-ink-500">{e.name} · {formatDate(e.event_date)}</p>
      <h1 className="mb-4 text-2xl font-bold tracking-tight sm:text-3xl">{lang === "ar" ? "إضافة مزودين" : "Ajouter des prestataires"}</h1>
      <SupplierPicker eventId={id} suppliers={pick.suppliers} products={pick.products} fin={fin} lang={lang} />
    </div>
  );
}
