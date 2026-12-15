import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO, addDays } from "@/lib/dates";
import { CallForm } from "./call-form";

export const metadata = { title: "Nouvel appel" };

export default async function NewCall({ searchParams }: { searchParams: Promise<{ type?: string; tel?: string; client?: string; event?: string }> }) {
  const sp = await searchParams;
  const s = await requirePerm(["finance.view", "quotes.make", "clients.manage", "events.manage"]);
  const supabase = await createClient();
  const { data: staff } = await supabase.from("employees").select("id, first_name, last_name").eq("status", "actif").order("first_name");
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  let preset: { clientId: string | null; eventId: string | null; label: string | null; phone: string | null } = { clientId: uuid(sp.client), eventId: uuid(sp.event), label: null, phone: sp.tel ?? null };
  if (preset.eventId) {
    const { data: e } = await supabase.from("events").select("name, client_id, client_phone, client_name").eq("id", preset.eventId).maybeSingle();
    if (e) preset = { ...preset, clientId: preset.clientId ?? e.client_id, label: e.name, phone: preset.phone ?? e.client_phone };
  } else if (preset.clientId) {
    const { data: c } = await supabase.from("clients").select("name, phone, whatsapp").eq("id", preset.clientId).maybeSingle();
    if (c) preset = { ...preset, label: c.name, phone: preset.phone ?? c.phone ?? c.whatsapp };
  }
  const rappel = sp.type === "rappel";
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{rappel ? "⏰ À rappeler" : "📞 Nouvel appel"}</h1>
      <CallForm kind={rappel ? "rappel" : "appel"} me={s.employee.id} staff={(staff ?? []).map((e) => ({ id: e.id as string, name: `${e.first_name} ${e.last_name ?? ""}`.trim() }))}
        preset={preset} tomorrow={addDays(todayISO(), 1)} />
    </div>
  );
}
