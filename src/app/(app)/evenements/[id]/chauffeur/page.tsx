import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, FileText, MapPin, Navigation, Package, Phone, Truck } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NeedDate } from "@/components/events/need-date";
import { formatDate, formatDayLong, toLocalISODate, toLocalTime } from "@/lib/dates";
import { signedUrls } from "@/lib/storage";
import { STOCK_BUCKET } from "@/lib/stock";
import { ROLES, type RoleKey } from "@/lib/team";
import type { DatedEvent } from "@/lib/types";

export const metadata = { title: "Fiche chauffeur" };

/** Tout ce qu'il faut au chauffeur sur une page : adresse, contact sur place, créneaux, consignes, chargement, bon de livraison. Aucun prix. */
export default async function DriverSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle<DatedEvent>();
  if (!e) notFound();
  if (!e.event_date) return <NeedDate id={id} what="la fiche chauffeur" />;
  const [{ data: asg }, { data: lines }] = await Promise.all([
    supabase.from("event_assignments").select("id, employee_id, external_name, role, mission, start_at, end_at, vehicle_id, employees!event_assignments_employee_id_fkey(first_name), vehicles(name, plate)").eq("event_id", id).order("start_at", { nullsFirst: false }),
    supabase.from("event_items").select("qty, status, stock_items(name, photo_path, ref_code, code)").eq("event_id", id).order("created_at"),
  ]);
  type A = { id: string; employee_id: string | null; external_name: string | null; role: string; mission: string | null; start_at: string | null; end_at: string | null; employees: { first_name: string } | null; vehicles: { name: string; plate: string | null } | null };
  const missions = ((asg ?? []) as unknown as A[]).filter((a) => ["chauffeur", "magasinier", "installateur", "responsable"].includes(a.role) || a.vehicles);
  const mine = missions.filter((a) => a.employee_id === s.employee.id);
  type Li = { qty: number; status: string; stock_items: { name: string; photo_path: string | null; ref_code?: string | null; code?: string | null } | null };
  const items = (lines ?? []) as unknown as Li[];
  const urls = await signedUrls(supabase, STOCK_BUCKET, items.map((l) => l.stock_items?.photo_path ?? null));
  const place = e.city && e.address?.toLowerCase().includes(e.city.toLowerCase()) ? e.address : [e.address, e.city].filter(Boolean).join(", ");
  const maps = place ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}` : null;
  const waze = place ? `https://waze.com/ul?q=${encodeURIComponent(place)}&navigate=yes` : null;
  const tel = (e.site_contact_phone ?? "").replace(/[^\d+]/g, "");
  const slot = (a: A) => a.start_at ? `${toLocalISODate(a.start_at) !== e.event_date ? `${formatDate(a.start_at)} ` : ""}${toLocalTime(a.start_at)}${a.end_at ? ` → ${toLocalTime(a.end_at)}` : ""}` : "Heure à confirmer";
  const Box = ({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) => (
    <section className="rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line"><h2 className="mb-2 flex items-center gap-2 text-lg font-bold">{icon}{title}</h2>{children}</section>
  );
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-brass-700">Fiche chauffeur</p>
        <h1 className="text-2xl font-bold leading-tight" dir="auto">{e.name}</h1>
        <p className="text-ink-600">{formatDayLong(e.event_date)}</p>
      </header>
      <Box icon={<MapPin className="h-5 w-5 text-brand-700" aria-hidden />} title="Adresse">
        <p className="text-[17px] font-semibold" dir="auto">{place || "Adresse à demander au responsable"}</p>
        {maps && <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={maps} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 font-bold text-white"><Navigation className="h-5 w-5" aria-hidden /> Google Maps</a>
          <a href={waze!} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl font-bold ring-1 ring-line">Waze</a>
        </div>}
      </Box>
      <Box icon={<Phone className="h-5 w-5 text-brand-700" aria-hidden />} title="Contact sur place">
        {e.site_contact_name || tel ? (
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold">{e.site_contact_name ?? "Contact"}<span className="num block text-ink-500">{e.site_contact_phone}</span></p>
            {tel && <a href={`tel:${tel}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-charcoal px-4 font-bold text-white"><Phone className="h-5 w-5" aria-hidden /> Appeler</a>}
          </div>
        ) : <p className="text-ink-500">Pas de contact sur place indiqué. Appelez le responsable de l&apos;événement.</p>}
      </Box>
      <Box icon={<Clock className="h-5 w-5 text-brand-700" aria-hidden />} title="Créneaux">
        <dl className="mb-2 grid grid-cols-2 gap-2 text-sm">
          {([["Chargement", e.load_at], ["Livraison", e.delivery_at], ["Montage", e.setup_at], ["Démontage", e.teardown_at]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-ink-500">{k}</dt><dd className="num text-lg font-bold">{toLocalTime(v)}</dd></div>)}
        </dl>
        {missions.length ? (
          <ul className="divide-y divide-line">
            {missions.map((a) => (
              <li key={a.id} className={`py-2 ${mine.includes(a) ? "font-semibold" : ""}`}>
                <span className="num">{slot(a)}</span> · {a.mission ?? ROLES[a.role as RoleKey]?.fr} · {a.employees?.first_name ?? a.external_name}{mine.includes(a) ? " (moi)" : ""}
                {a.vehicles && <span className="block text-sm text-ink-600"><Truck className="me-1 inline h-4 w-4" aria-hidden />{a.vehicles.name}{a.vehicles.plate ? ` · ${a.vehicles.plate}` : ""}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-500">Aucune mission de transport affectée pour l&apos;instant.</p>}
      </Box>
      {e.access_notes && <Box icon={<FileText className="h-5 w-5 text-brand-700" aria-hidden />} title="Consignes d'accès"><p className="whitespace-pre-line text-[16px]">{e.access_notes}</p></Box>}
      <Box icon={<Package className="h-5 w-5 text-brand-700" aria-hidden />} title={`À charger (${items.reduce((a, l) => a + l.qty, 0)} pièces)`}>
        {items.length ? (
          <ul className="divide-y divide-line">
            {items.map((l, i) => {
              const ph = l.stock_items?.photo_path ? urls.get(l.stock_items.photo_path) : null;
              return (
                <li key={i} className="flex items-center gap-3 py-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {ph ? <img src={ph} alt="" loading="lazy" className="h-12 w-12 rounded-lg object-cover" /> : <span className="h-12 w-12 rounded-lg bg-sand-100" />}
                  <span className="flex-1 font-semibold">{l.stock_items?.name ?? "Article"}<span className="block text-xs text-ink-400">{l.stock_items?.ref_code ?? l.stock_items?.code ?? ""}</span></span>
                  <span className="num text-xl font-bold">×{l.qty}</span>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-ink-500">Rien à charger pour l&apos;instant.</p>}
      </Box>
      <div className="grid gap-2 sm:grid-cols-2">
        <Link href={`/evenements/${id}/bon-livraison`} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-brand-600 text-lg font-bold text-white shadow-card"><FileText className="h-5 w-5" aria-hidden /> Bon de livraison</Link>
        <a href={`/api/pdf/fiche/${id}`} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl text-lg font-bold ring-1 ring-line"><FileText className="h-5 w-5" aria-hidden /> Fiche technique (PDF)</a>
        <Link href={`/hors-ligne?telecharger=1&e=${id}`} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl text-lg font-bold ring-1 ring-line sm:col-span-2">Garder hors connexion (fiche + PDF)</Link>
      </div>
    </div>
  );
}
