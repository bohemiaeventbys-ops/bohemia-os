import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadEmployees } from "@/lib/queries";
import { getLang } from "@/lib/lang";
import { fullName } from "@/lib/format";
import { QuickEventForm } from "./quick-form";

export const metadata = { title: "Créer un événement" };

/** Formulaire court : on enregistre un brouillon avec ce qu'on sait, la fiche se complète ensuite. */
export default async function NewEvent({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const sp = await searchParams;
  const s = await requirePerm("events.manage");
  const ar = (await getLang()) === "ar";
  const supabase = await createClient();
  const [employees, { data: clients }] = await Promise.all([
    loadEmployees(supabase),
    supabase.from("clients").select("id, name, phone, whatsapp, city").order("name").limit(5000),
  ]);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow={<Link href="/evenements" className="hover:underline">{ar ? "الأحداث" : "Événements"}</Link>} title={ar ? "حدث جديد" : "Créer un événement"}
        subtitle={ar ? "سجلي داكشي لي عارفة دابا، والباقي من بعد." : "Notez ce que vous savez maintenant. Le reste se complète sur la fiche."} />
      <Card><CardBody className="py-6">
        <QuickEventForm ar={ar} me={s.employee.id} presetClient={sp.client}
          clients={(clients ?? []) as { id: string; name: string; phone: string | null; whatsapp: string | null; city: string | null }[]}
          people={employees.map((e) => ({ id: e.id, name: fullName(e) }))} />
      </CardBody></Card>
      <p className="mt-4 text-center text-sm text-ink-500">
        <Link href="/evenements/nouveau/complet" className="font-semibold underline">{ar ? "الاستمارة الكاملة" : "Formulaire complet (design, mobilier et prestataires en une fois)"}</Link>
      </p>
    </div>
  );
}
