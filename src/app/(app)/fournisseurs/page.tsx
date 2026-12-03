import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs } from "@/components/ui/tabs";
import { ButtonLink } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SUPPLIER_KIND, type Supplier } from "@/lib/suppliers";
import { ContactButtons } from "./contact-buttons";
import { Search } from "lucide-react";

const KIND_CLS: Record<Supplier["kind"], string> = { prestataire: "bg-rose-50 ring-rose-200", fournisseur: "bg-mist-50 ring-mist-200", sous_traitant: "bg-teal-50 ring-teal-200" };

export const metadata = { title: "Fournisseurs & prestataires" };

type SP = { type?: string; cat?: string; q?: string; archives?: string; vue?: string };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.from("suppliers").select("*").order("name");
  const all = ((data ?? []) as Supplier[]).filter((x) => (sp.archives ? !x.is_active : x.is_active));
  const type = sp.type && sp.type in SUPPLIER_KIND ? sp.type : "tous";
  const q = (sp.q ?? "").trim().toLowerCase();
  const list = all.filter((x) => (type === "tous" || x.kind === type) && (!sp.cat || x.categories.includes(sp.cat))
    && (!q || [x.name, x.contact_name, x.notes, ...x.categories].some((v) => (v ?? "").toLowerCase().includes(q))));
  const fin = s.can("finance.view");
  const [{ data: ex }, { data: bk }] = fin
    ? await Promise.all([
        supabase.from("expenses").select("supplier_id, amount_mad, paid_mad").not("supplier_id", "is", null),
        supabase.from("supplier_bank").select("supplier_id, bank_name, payment_mode"),
      ])
    : [{ data: [] }, { data: [] }];
  const money = new Map<string, { total: number; rest: number }>();
  for (const e of (ex ?? []) as { supplier_id: string; amount_mad: number; paid_mad: number }[]) {
    const m = money.get(e.supplier_id) ?? { total: 0, rest: 0 };
    m.total += Number(e.amount_mad); m.rest += Math.max(0, Number(e.amount_mad) - Number(e.paid_mad));
    money.set(e.supplier_id, m);
  }
  const PAY: Record<string, string> = { virement: "Virement", especes: "Espèces", cheque: "Chèque", mixte: "Virement ou espèces" };
  const banks = new Map(((bk ?? []) as { supplier_id: string; bank_name: string | null; payment_mode: string }[]).map((b) => [b.supplier_id, b]));
  const cats = Array.from(new Set(all.flatMap((x) => x.categories))).sort((a, b) => a.localeCompare(b, "fr"));
  const link = (p: Partial<SP>) => {
    const u = new URLSearchParams(Object.entries({ type: type === "tous" ? undefined : type, cat: sp.cat, q: sp.q, archives: sp.archives, vue: sp.vue, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/fournisseurs${u.size ? `?${u}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Fournisseurs & prestataires" subtitle="Qui appeler pour la moquette, l'animation, l'impression, le bois…"
        actions={s.can("suppliers.manage") && <ButtonLink href="/fournisseurs/nouveau" size="lg"><Plus className="h-5 w-5" /> Ajouter</ButtonLink>} />
      <Tabs active={type} items={[
        { key: "tous", label: "Tous", href: link({ type: undefined }), count: all.length },
        ...Object.entries(SUPPLIER_KIND).map(([k, v]) => ({ key: k, label: v.plural, href: link({ type: k }), count: all.filter((x) => x.kind === k).length })),
      ]} />
      <form action="/fournisseurs" className="relative mb-4">
        {type !== "tous" && <input type="hidden" name="type" value={type} />}
        <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" />
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Chercher : nom, glace, crêpes…" className="field h-14 ps-12 text-lg" />
      </form>
      {sp.vue === "tableau" && fin ? (
        <DataTable exportName="fournisseurs" empty="Personne ne correspond. Essayez un autre mot ou retirez le filtre."
        columns={[
          { key: "name", label: "Nom", filter: "text" },
          { key: "kind", label: "Type", type: "badge", filter: "select" },
          { key: "cats", label: "Catégories", filter: "select" },
          { key: "contact", label: "Contact", filter: "text" },
          { key: "phone", label: "Téléphone" },
          ...(fin ? [
            { key: "bank", label: "Banque", filter: "select" as const },
            { key: "pay", label: "Paiement", filter: "select" as const },
            { key: "total", label: "Total facturé", type: "money" as const, sum: true },
            { key: "rest", label: "Reste à payer", type: "money" as const, sum: true },
          ] : []),
        ]}
        rows={list.map((x) => ({
          id: x.id, href: `/fournisseurs/${x.id}`, view: `/fournisseurs/${x.id}`,
          cells: {
            name: x.name, kind: SUPPLIER_KIND[x.kind].label, cats: x.categories.join(" · "), contact: x.contact_name, phone: x.phone,
            bank: banks.get(x.id)?.bank_name, pay: banks.get(x.id) ? PAY[banks.get(x.id)!.payment_mode] : null,
            total: money.get(x.id)?.total ?? 0, rest: money.get(x.id)?.rest ?? 0,
          },
          tones: { kind: SUPPLIER_KIND[x.kind].tone },
        }))} />
      ) : list.length === 0 ? <p className="rounded-2xl bg-paper p-6 text-center text-base text-ink-500 ring-1 ring-line">Personne ne correspond.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((x) => (
            <li key={x.id} className={`rounded-2xl p-4 ring-1 ${KIND_CLS[x.kind]}`}>
              <Link href={`/fournisseurs/${x.id}`} className="block">
                <span className="block text-lg font-bold leading-tight">{x.name}</span>
                <span className="mt-0.5 block text-sm font-semibold text-ink-600">{SUPPLIER_KIND[x.kind].label}{x.categories.length ? ` · ${x.categories.join(" · ")}` : ""}</span>
                {fin && (money.get(x.id)?.rest ?? 0) > 0 && <span className="mt-1 block text-sm font-bold text-clay-700">Reste à payer : {Math.round(money.get(x.id)!.rest).toLocaleString("fr-FR")} DH</span>}
              </Link>
              <div className="mt-3"><ContactButtons s={x} size="md" /></div>
            </li>
          ))}
        </ul>
      )}
      {fin && <p className="mt-4 text-sm"><Link className="link" href={sp.vue === "tableau" ? link({ vue: undefined }) : link({ vue: "tableau" })}>{sp.vue === "tableau" ? "← Vue simple" : "Voir le tableau avec les montants"}</Link></p>}
      <p className="mt-2 text-sm"><Link className="link" href={sp.archives ? "/fournisseurs" : "/fournisseurs?archives=1"}>{sp.archives ? "← Retour aux actifs" : "Voir les archivés"}</Link></p>
    </>
  );
}
