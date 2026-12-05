import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { requirePerm } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { cashT, dh } from "@/lib/caisse";
import { loadRegisters, pickRegister } from "@/lib/caisse-server";
import { CashNav } from "../cash-nav";
import { grantAccess, inviteToRegister, revokeAccess, saveRegister, saveReminder } from "../actions";

export const metadata = { title: "Caisse : réglages" };

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

export default async function CashSettingsPage({ searchParams }: { searchParams: Promise<{ caisse?: string }> }) {
  const sp = await searchParams;
  await requirePerm("finance.view");
  const lang = await getLang();
  const t = cashT(lang);
  const supabase = await createClient();
  const registers = await loadRegisters(supabase);
  const reg = pickRegister(registers, sp.caisse);
  const [{ data: access }, { data: emps }, { data: settings }, { data: reqs }, { data: counts }] = await Promise.all([
    supabase.from("cash_access").select("register_id, employee_id, granted_at"),
    supabase.from("employees").select("id, first_name, last_name, user_id, email, status").eq("status", "actif").order("first_name"),
    supabase.from("cash_settings").select("*").maybeSingle(),
    supabase.from("cash_correction_requests").select("id, movement_id, reason, created_at").eq("status", "en_attente").order("created_at"),
    supabase.from("cash_counts").select("id, register_id, difference, created_at").eq("status", "soumis").order("created_at"),
  ]);
  const people = (emps ?? []) as { id: string; first_name: string; last_name: string | null; user_id: string | null; email: string | null }[];
  const name = (id: string) => { const e = people.find((p) => p.id === id); return e ? `${e.first_name} ${e.last_name ?? ""}`.trim() : "—"; };
  const ayman = people.find((p) => /^ayman/i.test(p.first_name));

  return (
    <>
      <PageHeader title={t.settings} subtitle="Accès, solde initial, rappel de fin de semaine. Réservé à la direction." />
      <CashNav active="reglages" lang={lang} manager registers={registers} current={reg} />
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          {registers.map((r) => (
            <Card key={r.id}>
              <CardHeader title={r.name} subtitle={`Solde initial ${dh(r.opening_balance)}`} tone="sand" />
              <CardBody>
                <ActionForm action={saveRegister} className="space-y-3">
                  <input type="hidden" name="id" value={r.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Nom de la caisse"><Input name="name" defaultValue={r.name} required /></Field>
                    <Field label="Société"><Input name="company_name" defaultValue={r.company_name} required /></Field>
                    <Field label="Solde initial (DH)" hint="Espèces présentes au démarrage de la caisse."><Input name="opening_balance" inputMode="decimal" defaultValue={String(r.opening_balance)} dir="ltr" /></Field>
                    <Field label="Date du solde initial"><Input type="date" name="opening_date" defaultValue={r.opening_date ?? ""} /></Field>
                  </div>
                  <Field label="Activités (filtre du journal)" hint="Séparées par des virgules. Activités de la même société = même caisse.">
                    <Input name="activities" defaultValue={r.activities.join(", ")} />
                  </Field>
                  <SubmitButton>Enregistrer</SubmitButton>
                </ActionForm>
              </CardBody>
            </Card>
          ))}
          <details className="card">
            <summary className="cursor-pointer px-5 py-4 font-semibold">+ Ajouter une caisse pour une autre société</summary>
            <CardBody>
              <ActionForm action={saveRegister} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Nom de la caisse"><Input name="name" required placeholder="Caisse Société X" /></Field>
                  <Field label="Société"><Input name="company_name" required /></Field>
                  <Field label="Solde initial (DH)"><Input name="opening_balance" inputMode="decimal" defaultValue="0" dir="ltr" /></Field>
                  <Field label="Date du solde initial"><Input type="date" name="opening_date" /></Field>
                </div>
                <Field label="Activités"><Input name="activities" /></Field>
                <SubmitButton variant="secondary">Créer la caisse</SubmitButton>
              </ActionForm>
            </CardBody>
          </details>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Accès « Saisie caisse »" subtitle="Consulter le solde et le journal, saisir, joindre des pièces, compter. Jamais modifier une écriture définitive." tone="teal" />
            <CardBody className="space-y-5">
              {registers.map((r) => {
                const list = (access ?? []).filter((a) => a.register_id === r.id);
                return (
                  <div key={r.id}>
                    <p className="mb-2 text-sm font-semibold">{r.name}</p>
                    {list.length === 0 ? <p className="text-sm text-ink-400">Personne pour l&apos;instant.</p> : (
                      <ul className="space-y-1">
                        {list.map((a) => (
                          <li key={a.employee_id} className="flex items-center gap-2 text-sm">
                            <span className="flex-1">{name(a.employee_id)} <span className="text-xs text-ink-400">depuis le {formatDateTime(a.granted_at)}</span></span>
                            <ActionForm action={revokeAccess}><input type="hidden" name="register_id" value={r.id} /><input type="hidden" name="employee_id" value={a.employee_id} />
                              <SubmitButton size="sm" variant="ghost">Retirer</SubmitButton></ActionForm>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
              <ActionForm action={grantAccess} className="space-y-3 rounded-xl bg-sand-50 p-3 ring-1 ring-line">
                <p className="text-sm font-semibold">Sélectionner un compte existant</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Personne">
                    <Select name="employee_id" required defaultValue={ayman?.id ?? ""}>
                      <option value="">—</option>
                      {people.map((p) => <option key={p.id} value={p.id}>{`${p.first_name} ${p.last_name ?? ""}`.trim()}{p.user_id ? "" : " (pas encore de compte)"}</option>)}
                    </Select>
                  </Field>
                  <Field label="Caisse">
                    <Select name="register_id" defaultValue={reg?.id}>{registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
                  </Field>
                </div>
                <SubmitButton>Donner l&apos;accès</SubmitButton>
              </ActionForm>
              <ActionForm action={inviteToRegister} className="space-y-3 rounded-xl bg-sand-50 p-3 ring-1 ring-line">
                <p className="text-sm font-semibold">Ou inviter par e-mail</p>
                <p className="text-xs text-ink-400">Crée son compte de connexion s&apos;il n&apos;en a pas, envoie le lien pour choisir son mot de passe et lui attribue la caisse.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Personne">
                    <Select name="employee_id" required defaultValue={ayman?.id ?? ""}>
                      <option value="">—</option>
                      {people.map((p) => <option key={p.id} value={p.id}>{`${p.first_name} ${p.last_name ?? ""}`.trim()}</option>)}
                    </Select>
                  </Field>
                  <Field label="E-mail"><Input type="email" name="email" required defaultValue={ayman?.email ?? ""} dir="ltr" /></Field>
                  <Field label="Caisse">
                    <Select name="register_id" defaultValue={reg?.id}>{registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
                  </Field>
                </div>
                <SubmitButton variant="secondary">Envoyer l&apos;invitation</SubmitButton>
              </ActionForm>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Rappel de fin de semaine" tone="ochre"
              subtitle={settings?.reminder_weekday && settings.reminder_time
                ? `Actif : chaque ${DAYS[settings.reminder_weekday - 1].toLowerCase()} à ${String(settings.reminder_time).slice(0, 5)} (heure de Casablanca)`
                : "Pas encore réglé : choisissez le jour et l'heure pour l'activer."} />
            <CardBody>
              <p className="mb-3 text-sm text-ink-500">Pour Ayman et vous, dans les notifications de la plateforme : toutes les dépenses « Facture à demander » ou « Facture demandée », regroupées par fournisseur.</p>
              <ActionForm action={saveReminder} className="flex flex-wrap items-end gap-3">
                <Field label="Jour">
                  <Select name="weekday" defaultValue={settings?.reminder_weekday ? String(settings.reminder_weekday) : ""}>
                    <option value="">— aucun —</option>
                    {DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
                  </Select>
                </Field>
                <Field label="Heure (Casablanca)"><Input type="time" name="time" defaultValue={settings?.reminder_time ? String(settings.reminder_time).slice(0, 5) : ""} /></Field>
                <SubmitButton>Enregistrer</SubmitButton>
              </ActionForm>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="À traiter" tone="plum" />
            <CardBody className="space-y-2 text-sm">
              {(reqs ?? []).length === 0 && (counts ?? []).length === 0 && <p className="text-ink-400">Rien en attente.</p>}
              {(reqs ?? []).map((r) => (
                <p key={r.id}><Link className="link" href={`/caisse/${r.movement_id}`}>Correction demandée</Link> : {r.reason} <span className="text-xs text-ink-400">({formatDateTime(r.created_at)})</span></p>
              ))}
              {(counts ?? []).map((c) => (
                <p key={c.id}><Link className="link" href={`/caisse/comptage?caisse=${c.register_id}`}>Écart de comptage</Link> : {dh(Number(c.difference))} <span className="text-xs text-ink-400">({formatDateTime(c.created_at)})</span></p>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
