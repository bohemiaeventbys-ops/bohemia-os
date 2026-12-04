import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { TripForm } from "./trip-form";

export const metadata = { title: "Véhicule" };

/** Page du chauffeur : prendre et déposer le véhicule. */
export default async function MyVehiclePage() {
  const s = await requireSession();
  const supabase = await createClient();
  const [{ data: vs }, { data: mine }, { data: last }] = await Promise.all([
    supabase.from("vehicles").select("id, name, km").eq("is_active", true).order("name"),
    supabase.from("vehicle_trips").select("id, vehicle_id, out_at, out_km").eq("employee_id", s.employee.id).is("in_at", null).maybeSingle(),
    supabase.from("vehicle_trips").select("id, vehicle_id, out_at, in_at, out_km, in_km").eq("employee_id", s.employee.id).not("in_at", "is", null).order("in_at", { ascending: false }).limit(5),
  ]);
  const vehicles = (vs ?? []) as { id: string; name: string; km: number | null }[];
  const name = (id: string) => vehicles.find((v) => v.id === id)?.name ?? "Véhicule";
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <PageHeader title="🚚 Véhicule" subtitle={mine ? "Vous avez le véhicule : déposez-le avec les photos." : "Avant de partir : kilométrage, carburant et photos."} />
      <Card className="p-5">
        {mine ? (
          <>
            <p className="mb-4 rounded-xl bg-teal-50 px-4 py-3 font-semibold text-teal-800">{name(mine.vehicle_id as string)} pris le {formatDateTime(mine.out_at as string)}{mine.out_km ? ` à ${mine.out_km} km` : ""}.</p>
            <TripForm mode="in" tripId={mine.id as string} outKm={mine.out_km as number | null} />
          </>
        ) : vehicles.length === 0 ? <Empty title="Aucun véhicule enregistré." /> : <TripForm mode="out" vehicles={vehicles} />}
      </Card>
      {(last ?? []).length > 0 && (
        <Card className="p-5">
          <p className="mb-2 font-bold text-ink-600">Mes derniers trajets</p>
          <ul className="space-y-1 text-sm">
            {(last ?? []).map((t) => <li key={t.id as string}>{name(t.vehicle_id as string)} · {formatDateTime(t.out_at as string)} → {formatDateTime(t.in_at as string)}{t.in_km && t.out_km ? ` · ${Number(t.in_km) - Number(t.out_km)} km` : ""}</li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}
