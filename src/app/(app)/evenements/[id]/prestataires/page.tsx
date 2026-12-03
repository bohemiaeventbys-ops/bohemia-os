import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { getLang } from "@/lib/lang";
import { loadSupplierPick } from "@/lib/supplier-pick";
import { SupplierPicker } from "../../supplier-picker";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { saveSupplier } from "../../../fournisseurs/actions";

export const metadata = { title: "Ajouter des prestataires" };

/** Choisir des prestataires et leurs articles pour un événement existant. */
export default async function PickSuppliers({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ajoute?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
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
      {sp.ajoute && <p className="mb-3 rounded-2xl bg-sage-100 px-4 py-3 font-bold text-sage-800">✓ Prestataire ajouté : il est dans la liste ci-dessous.</p>}
      {s.can("suppliers.manage") && (
        <details className="mb-4 rounded-2xl bg-rose-50 ring-1 ring-rose-200">
          <summary className="cursor-pointer list-none px-4 py-3 text-base font-bold text-rose-700">+ Il n&apos;est pas dans la liste ? Ajouter un nouveau prestataire</summary>
          <ActionForm action={saveSupplier} className="grid gap-2 border-t border-rose-200 p-4 sm:grid-cols-3">
            <input type="hidden" name="kind" value="prestataire" />
            <input type="hidden" name="back" value={`/evenements/${id}/prestataires`} />
            <Input name="name" required placeholder="Nom (ex. Mouna)" className="h-12 text-base" />
            <Input name="phone" type="tel" placeholder="Téléphone" className="h-12 text-base" />
            <Input name="categories_extra" placeholder="Ce qu'il fait (ex. Crêpes)" className="h-12 text-base" />
            <SubmitButton size="lg" className="sm:col-span-3">Ajouter</SubmitButton>
          </ActionForm>
        </details>
      )}
      <SupplierPicker eventId={id} suppliers={pick.suppliers} products={pick.products} fin={fin} lang={lang} />
    </div>
  );
}
