import Link from "next/link";
import { CheckCircle2, MessageCircle, Phone } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { buttonClass } from "@/components/ui/button";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { telLink, waLink } from "@/lib/suppliers";
import type { Activity } from "@/lib/activities";
import { refuseWebOrder, validateWebOrder } from "./actions";

export const metadata = { title: "Commandes du site" };
export const dynamic = "force-dynamic";

type Order = {
  id: string; ref: string; status: "nouvelle" | "validee" | "refusee"; parent_name: string | null; phone: string | null;
  event_date: string | null; time_start: string | null; time_end: string | null; place: string | null; outside_casa: boolean;
  pack: string | null; kids: number | null; child_name: string | null; child_age: string | null; theme: string | null;
  acts: { code: string; qty: number }[]; total_mad: number | null; message: string | null; event_id: string | null; created_at: string;
};

/** Les demandes envoyées depuis le site Bohemia Birthdays : un toucher pour créer l'événement */
export default async function WebOrdersPage({ searchParams }: { searchParams: Promise<{ voir?: string }> }) {
  const sp = await searchParams;
  const s = await requirePerm(["finance.view", "quotes.make", "events.manage"]);
  const money = s.can("finance.view") || s.can("quotes.make");
  const supabase = await createClient();
  const done = sp.voir === "traitees";
  let q = supabase.from("web_orders").select("*").order("created_at", { ascending: false }).limit(100);
  q = done ? q.neq("status", "nouvelle") : q.eq("status", "nouvelle");
  const [{ data, error }, { data: cat }] = await Promise.all([q, supabase.from("activity_catalog").select("code, name, emoji")]);
  const orders = (data ?? []) as Order[];
  const names = new Map(((cat ?? []) as Pick<Activity, "code" | "name" | "emoji">[]).map((a) => [a.code, a]));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-3xl font-bold tracking-tight">Commandes du site 🎈</h1>
      <div className="flex gap-2">
        <Link href="/commandes-site" className={buttonClass(done ? "secondary" : "primary", "md")}>À traiter</Link>
        <Link href="/commandes-site?voir=traitees" className={buttonClass(done ? "primary" : "secondary", "md")}>Déjà traitées</Link>
      </div>
      {error && <p className="rounded-2xl bg-clay-50 p-4 text-clay-700">La mise à jour n&apos;est pas encore installée. Réessayez dans quelques minutes.</p>}
      {!error && orders.length === 0 && <p className="rounded-2xl bg-paper p-6 text-center text-base text-ink-500 ring-1 ring-line">{done ? "Rien ici." : "Aucune nouvelle demande. Elles arrivent ici dès qu'un client envoie sa commande sur le site."}</p>}
      <ul className="space-y-3">
        {orders.map((o) => {
          const tel = telLink(o.phone); const wa = waLink(o.phone);
          return (
            <li key={o.id} className="card overflow-hidden">
              <div className="bg-rose-50 px-5 py-4">
                <p className="text-xs font-bold text-rose-700">{o.ref} · reçue le {formatDate(o.created_at.slice(0, 10))}</p>
                <p className="text-xl font-bold">{o.child_name ? `🎂 ${o.child_name}${o.child_age ? `, ${o.child_age} ans` : ""}` : "🎂 Anniversaire"}</p>
                <p className="text-base font-semibold text-ink-600">{o.event_date ? formatDate(o.event_date) : "Date ?"}{o.time_start ? ` · ${o.time_start}–${o.time_end ?? ""}` : ""}</p>
              </div>
              <div className="space-y-2 px-5 py-4 text-base">
                <p><b>{o.parent_name ?? "Client"}</b>{o.phone ? ` · ${o.phone}` : ""}</p>
                {o.place && <p>📍 {o.place}{o.outside_casa ? " (hors Casablanca)" : ""}</p>}
                <p>🎁 {o.pack ? `Formule ${o.pack}` : "Sans formule"}{o.kids ? ` · ${o.kids} enfants` : ""}{o.theme ? ` · thème ${o.theme}` : ""}</p>
                {o.acts.length > 0 && (
                  <p className="flex flex-wrap gap-1.5">{o.acts.map((a) => { const n = names.get(a.code); return <span key={a.code} className="rounded-full bg-teal-50 px-3 py-1 text-sm font-semibold ring-1 ring-teal-200">{n?.emoji} {n?.name ?? a.code}</span>; })}</p>
                )}
                {money && o.total_mad != null && <p className="text-lg font-bold">Total : {formatMAD(Number(o.total_mad))} <span className="text-sm font-semibold text-ink-500">(acompte {formatMAD(Math.round(Number(o.total_mad) / 2))})</span></p>}
                {o.message && <details><summary className="cursor-pointer text-sm font-bold text-plum-700">Voir le message complet</summary><pre className="mt-2 whitespace-pre-wrap rounded-xl bg-sand-50 p-3 font-sans text-sm">{o.message}</pre></details>}
              </div>
              <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4">
                {tel && <a href={tel} className={buttonClass("secondary", "lg")}><Phone className="h-5 w-5" /> Appeler</a>}
                {wa && <a href={wa} target="_blank" rel="noreferrer" className={buttonClass("success", "lg")}><MessageCircle className="h-5 w-5" /> WhatsApp</a>}
                {o.status === "nouvelle" ? (
                  <>
                    <ActionForm action={validateWebOrder}><input type="hidden" name="id" value={o.id} /><SubmitButton size="lg"><CheckCircle2 className="h-5 w-5" /> Valider et créer l&apos;événement</SubmitButton></ActionForm>
                    <ActionForm action={refuseWebOrder}><input type="hidden" name="id" value={o.id} /><SubmitButton size="lg" variant="ghost">Refuser</SubmitButton></ActionForm>
                  </>
                ) : o.event_id ? <Link href={`/evenements/${o.event_id}`} className={buttonClass("primary", "lg")}>Ouvrir l&apos;événement</Link> : <span className="self-center font-semibold text-ink-500">Refusée</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
