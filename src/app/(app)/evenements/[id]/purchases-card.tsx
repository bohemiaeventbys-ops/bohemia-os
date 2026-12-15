import Link from "next/link";
import { ShoppingCart } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { PURCHASE_STATUS, SERVICE_STATUS, type Purchase } from "@/lib/suppliers";

/** Achats et prestations externes reliés à l'événement (demandes d'achat, sans montants). */
export async function PurchasesCard({ eventId }: { eventId: string }) {
  const supabase = await createClient();
  const [{ data }, { data: svc }] = await Promise.all([
    supabase.from("purchase_requests").select("*").eq("event_id", eventId).order("created_at", { ascending: false }),
    supabase.from("event_services").select("id, status, service_time, suppliers(name)").eq("event_id", eventId).neq("status", "annule"),
  ]);
  const list = (data ?? []) as Purchase[];
  const services = (svc ?? []) as unknown as { id: string; status: string; service_time: string | null; suppliers: { name: string } | null }[];
  return (
    <Card>
      <CardHeader icon={<ShoppingCart />} tone="plum" title="Achats et prestataires" subtitle={`${list.length} achat(s) · ${services.length} prestataire(s)`}
        action={<Link href={`/achats/nouveau?evenement=${eventId}`} className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold ring-1 ring-line hover:bg-sand-50">Demander un achat</Link>} />
      {list.length + services.length === 0 ? <p className="px-5 py-4 text-sm text-ink-400">Aucun achat ni prestataire relié à cet événement.</p> : (
        <ul className="divide-y divide-line">
          {list.map((p) => (
            <li key={p.id}><Link href={`/achats/${p.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-sand-50">
              <span className="flex-1 font-semibold">{p.title}{p.needed_by && <span className="block text-xs font-normal text-ink-500">Pour le {formatDate(p.needed_by)}</span>}</span>
              <Badge tone={PURCHASE_STATUS[p.status].tone}>{PURCHASE_STATUS[p.status].label}</Badge>
            </Link></li>
          ))}
          {services.map((v) => (
            <li key={v.id} className="flex items-center gap-3 px-5 py-3"><span className="flex-1 font-semibold">{v.suppliers?.name ?? "Prestataire"}<span className="block text-xs font-normal text-ink-500">Prestation externe{v.service_time ? ` · ${v.service_time.slice(0, 5)}` : ""}</span></span><Badge tone={SERVICE_STATUS[v.status as keyof typeof SERVICE_STATUS]?.tone ?? "mist"}>{SERVICE_STATUS[v.status as keyof typeof SERVICE_STATUS]?.label ?? v.status}</Badge></li>
          ))}
        </ul>
      )}
    </Card>
  );
}
