import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Textarea } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { cashT, dh } from "@/lib/caisse";
import { loadRegisters, pickRegister } from "@/lib/caisse-server";
import { cn } from "@/lib/cn";
import { CashNav } from "../cash-nav";
import { submitCount, validateCount } from "../actions";

export const metadata = { title: "Caisse : comptage" };

type Count = { id: string; created_at: string; counted_amount: number; expected_amount: number; difference: number; comment: string | null; status: string; counted_by: string | null; validated_by: string | null; validation_note: string | null };

export default async function CountPage({ searchParams }: { searchParams: Promise<{ caisse?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const lang = await getLang();
  const t = cashT(lang);
  const supabase = await createClient();
  const registers = await loadRegisters(supabase);
  const reg = pickRegister(registers, sp.caisse);
  const manager = s.can("finance.view");
  if (!reg) return <Card><Empty title={t.noRegister} /></Card>;
  const [{ data: bal }, { data: counts }, { data: emps }] = await Promise.all([
    supabase.rpc("cash_balance", { p_register: reg.id, p_until: null }),
    supabase.from("cash_counts").select("*").eq("register_id", reg.id).order("created_at", { ascending: false }).limit(60),
    supabase.from("employees").select("id, first_name, last_name"),
  ]);
  const names = new Map((emps ?? []).map((e) => [e.id as string, `${e.first_name} ${e.last_name ?? ""}`.trim()]));
  const list = (counts ?? []) as Count[];
  return (
    <>
      <PageHeader title={t.count} subtitle={reg.name} />
      <CashNav active="comptage" lang={lang} manager={manager} registers={registers} current={reg} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={t.count} subtitle={t.countHint} tone="ochre" />
          <CardBody>
            <p className="mb-4 text-sm text-ink-500">{t.expected} : <span className="font-bold text-ink" dir="ltr">{dh(Number(bal ?? 0))}</span></p>
            <ActionForm action={submitCount} className="space-y-4" resetOnSuccess>
              <input type="hidden" name="register_id" value={reg.id} />
              <Field label={t.counted}><Input name="amount" inputMode="decimal" required className="h-16 text-3xl font-bold" dir="ltr" placeholder="0" /></Field>
              <Field label={t.comment} hint="Obligatoire s'il y a un écart."><Textarea name="comment" rows={2} /></Field>
              <SubmitButton size="lg" className="w-full">{t.count}</SubmitButton>
            </ActionForm>
            <p className="mt-3 text-xs text-ink-400">{t.countSaved}</p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Comptages précédents" />
          {list.length === 0 ? <Empty title="Aucun comptage pour l'instant." /> : (
            <ul className="divide-y divide-line">
              {list.map((c) => (
                <li key={c.id} className="space-y-1 px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{formatDateTime(c.created_at)}</span>
                    <span className="text-ink-400">{c.counted_by ? names.get(c.counted_by) : ""}</span>
                    <Badge tone={Number(c.difference) === 0 ? "sage" : c.status === "valide" ? "mist" : "clay"}>
                      {Number(c.difference) === 0 ? "Juste" : c.status === "valide" ? "Écart validé" : "Écart à valider"}
                    </Badge>
                  </div>
                  <p dir="ltr" className="tabular-nums">Compté {dh(Number(c.counted_amount))} · calculé {dh(Number(c.expected_amount))} ·{" "}
                    <span className={cn("font-bold", Number(c.difference) < 0 ? "text-clay-700" : Number(c.difference) > 0 ? "text-ochre-700" : "text-sage-700")}>
                      {t.difference} {Number(c.difference) > 0 ? "+" : ""}{dh(Number(c.difference))}</span></p>
                  {c.comment && <p className="text-ink-600">« {c.comment} »</p>}
                  {c.validation_note && c.status === "valide" && Number(c.difference) !== 0 && <p className="text-xs text-ink-400">Validé : {c.validation_note}</p>}
                  {manager && c.status === "soumis" && (
                    <ActionForm action={validateCount} className="flex flex-wrap gap-2 pt-1">
                      <input type="hidden" name="id" value={c.id} />
                      <Input name="note" placeholder="Note de validation (facultatif)" className="h-9 min-w-[12rem] flex-1" />
                      <SubmitButton size="sm" variant="success">Valider l&apos;écart</SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
