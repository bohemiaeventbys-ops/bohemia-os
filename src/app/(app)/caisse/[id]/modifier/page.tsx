import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { requireSession } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { cashT, type CashLine, type FormOptions } from "@/lib/caisse";
import { MovementForm } from "../../movement-form";

export const metadata = { title: "Caisse : modifier le brouillon" };

export default async function EditCashDraft({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSession();
  const lang = await getLang();
  const t = cashT(lang);
  const supabase = await createClient();
  const { data: m } = await supabase.from("cash_movements").select("id, register_id, status").eq("id", id).maybeSingle();
  if (!m) notFound();
  const [{ data: rows }, { data: reg }, { data: options }] = await Promise.all([
    supabase.rpc("cash_journal", { p_register: m.register_id, p_from: null, p_to: null }),
    supabase.from("cash_registers").select("*").eq("id", m.register_id).single(),
    supabase.rpc("cash_form_options", { p_register: m.register_id }),
  ]);
  const line = ((rows ?? []) as CashLine[]).find((l) => l.id === id);
  if (!line || !reg) notFound();
  if (line.status !== "brouillon") return <Card><CardBody>Écriture définitive : utilisez « {t.askCorrection} ». <Link className="link" href={`/caisse/${id}`}>{t.back}</Link></CardBody></Card>;
  return (
    <>
      <PageHeader title={t.edit} subtitle={line.reference} actions={<Link href={`/caisse/${id}`} className="link text-sm">← {t.back}</Link>} />
      <Card className="mx-auto max-w-3xl">
        <CardBody>
          <MovementForm registerId={reg.id} activities={reg.activities} direction={line.direction} options={options as FormOptions} today={todayISO()} lang={lang} initial={{ ...line, amount: Number(line.amount) }} />
        </CardBody>
      </Card>
    </>
  );
}
