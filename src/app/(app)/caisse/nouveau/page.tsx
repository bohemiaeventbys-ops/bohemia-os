import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { requireSession } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { cashT, type FormOptions } from "@/lib/caisse";
import { loadRegisters, pickRegister } from "@/lib/caisse-server";
import { MovementForm } from "../movement-form";

export const metadata = { title: "Caisse : nouveau mouvement" };

export default async function NewCashMovement({ searchParams }: { searchParams: Promise<{ sens?: string; caisse?: string; avance?: string }> }) {
  const sp = await searchParams;
  await requireSession();
  const lang = await getLang();
  const t = cashT(lang);
  const supabase = await createClient();
  const reg = pickRegister(await loadRegisters(supabase), sp.caisse);
  if (!reg) return <Card><Empty title={t.noRegister} /></Card>;
  const direction = sp.sens === "sortie" ? "sortie" : "entree";
  const { data: options, error } = await supabase.rpc("cash_form_options", { p_register: reg.id });
  if (error) return <Card><Empty title={error.message} /></Card>;
  return (
    <>
      <PageHeader title={direction === "entree" ? t.newEntry : t.newExit} subtitle={reg.name}
        actions={<Link href="/caisse" className="link text-sm">← {t.back}</Link>} />
      <Card className="mx-auto max-w-3xl">
        <CardBody>
          <MovementForm registerId={reg.id} activities={reg.activities} direction={direction} options={options as FormOptions} today={todayISO()} lang={lang} />
        </CardBody>
      </Card>
    </>
  );
}
