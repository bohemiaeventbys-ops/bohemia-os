import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import { buttonClass } from "@/components/ui/button";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { clientIp, getKioskToken } from "@/lib/kiosk";
import { formatDateTime } from "@/lib/dates";
import { addOfficeWifi, clearOfficeWifi, decideWifiRequest, registerKiosk, setKioskEmployee, toggleKiosk } from "../actions";

export default async function KiosksSettings() {
  await requirePerm("settings.manage");
  const supabase = await createClient();
  const { data: kiosks } = await supabase.from("kiosk_devices").select("*").order("created_at");
  const { data: settings } = await supabase.from("company_settings").select("office_ips").limit(1).maybeSingle();
  const officeIps = (settings?.office_ips ?? []) as string[];
  const { data: emps } = await supabase.from("employees").select("id, first_name, last_name").eq("status", "actif").order("first_name");
  const hasCookie = !!(await getKioskToken());
  const ip = await clientIp();
  const { data: reqData } = await supabase.from("wifi_requests").select("id, employee_id, network, created_at").eq("status", "en_attente").order("created_at", { ascending: false });
  const reqs = (reqData ?? []) as { id: string; employee_id: string; network: string; created_at: string }[];
  const empName = new Map((emps ?? []).map((e) => [e.id as string, `${e.first_name} ${e.last_name ?? ""}`.trim()]));
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-3 border-2 border-teal-300">
        <CardHeader title="📶 Wifi du bureau" subtitle="Le pointage marche seulement avec le wifi du bureau. Pas de téléphone. Un ordinateur = une seule personne." />
        <CardBody className="space-y-3">
          {officeIps.length
            ? <p className="rounded-xl bg-sage-100 px-4 py-3 text-base font-bold text-sage-700">✅ Wifi du bureau enregistré ({officeIps.join(", ")})</p>
            : <p className="rounded-xl bg-rose-100 px-4 py-3 text-base font-bold text-rose-700">⚠️ Pas encore enregistré. Au bureau, sur le wifi, touchez le bouton.</p>}
          <div className="flex flex-wrap gap-3">
            <ActionForm action={addOfficeWifi}><SubmitButton>📶 Je suis au bureau : enregistrer ce wifi</SubmitButton></ActionForm>
            {officeIps.length > 0 && <ActionForm action={clearOfficeWifi}><SubmitButton variant="danger">Effacer</SubmitButton></ActionForm>}
          </div>
          {reqs.map((r) => (
            <div key={r.id} className="space-y-2 rounded-2xl bg-mist-50 p-4 ring-2 ring-mist-200">
              <p className="font-bold">📶 {empName.get(r.employee_id) ?? "Un employé"} demande d&apos;ajouter ce wifi ({formatDateTime(r.created_at)})</p>
              <p className="text-sm text-ink-600">Acceptez seulement si la personne est bien au bureau.</p>
              <div className="flex flex-wrap gap-2">
                <ActionForm action={decideWifiRequest}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="ok" value="1" /><SubmitButton size="lg" variant="success">✅ Accepter</SubmitButton></ActionForm>
                <ActionForm action={decideWifiRequest}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="ok" value="0" /><SubmitButton size="lg" variant="secondary">Refuser</SubmitButton></ActionForm>
              </div>
            </div>
          ))}
          <p className="text-xs text-ink-400">Votre adresse actuelle : {ip ?? "?"}. Si le pointage refuse un jour au bureau, touchez de nouveau le bouton.</p>
        </CardBody>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader title="Postes de pointage autorisés" subtitle="Seuls ces ordinateurs peuvent afficher le kiosque. Les téléphones sont refusés." />
        {!kiosks?.length ? <Empty title="Aucun poste enregistré." /> : (
          <table className="table-base">
            <thead><tr><th>Poste</th><th>Personne</th><th>Dernière activité</th><th>Restriction IP</th><th>État</th><th /></tr></thead>
            <tbody>
              {kiosks.map((k) => (
                <tr key={k.id}>
                  <td className="font-medium">{k.name}</td>
                  <td>
                    <ActionForm action={setKioskEmployee} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={k.id} />
                      <select name="employee_id" defaultValue={k.employee_id ?? ""} className="h-8 rounded-lg border border-ink-200 px-2 text-xs">
                        <option value="">Libre (1er qui pointe)</option>
                        {(emps ?? []).map((e) => <option key={e.id} value={e.id}>{e.first_name} {e.last_name}</option>)}
                      </select>
                      <SubmitButton size="sm" variant="secondary">OK</SubmitButton>
                    </ActionForm>
                  </td>
                  <td className="text-ink-500">{formatDateTime(k.last_seen_at)}</td>
                  <td colSpan={3}>
                    <ActionForm action={toggleKiosk} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={k.id} />
                      <Input name="allowed_ip" defaultValue={k.allowed_ip ?? ""} placeholder="Aucune" className="h-8 w-36 py-0 text-xs" />
                      <Badge tone={k.is_active ? "sage" : "neutral"}>{k.is_active ? "Actif" : "Révoqué"}</Badge>
                      <SubmitButton size="sm" variant="secondary" name="active" value={k.is_active ? "1" : "0"}>Enregistrer</SubmitButton>
                      <SubmitButton size="sm" variant={k.is_active ? "danger" : "secondary"} name="active" value={k.is_active ? "0" : "1"}>{k.is_active ? "Révoquer" : "Réactiver"}</SubmitButton>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card>
        <CardHeader title="Enregistrer cet ordinateur" subtitle="À faire une seule fois, depuis l'ordinateur de pointage." />
        <CardBody className="space-y-4">
          {hasCookie && <p className="rounded-lg bg-sage-100 px-3 py-2 text-sm text-sage-700">Ce navigateur est déjà enregistré comme kiosque. <Link href="/kiosque" className="underline">Ouvrir le kiosque</Link></p>}
          <ActionForm action={registerKiosk} className="space-y-3">
            <Field label="Nom du poste"><Input name="name" placeholder="Ex. Accueil atelier" required /></Field>
            <Field label="Restreindre à l'IP du bureau (facultatif)" hint={ip ? `Votre IP actuelle : ${ip}` : undefined}><Input name="allowed_ip" placeholder={ip ?? ""} /></Field>
            <SubmitButton>Enregistrer cet ordinateur</SubmitButton>
          </ActionForm>
          <p className="text-xs leading-relaxed text-ink-400">Un jeton secret est stocké dans ce navigateur (cookie non lisible par JavaScript) et seule son empreinte est conservée en base. Conseil : ouvrez ensuite <strong>/kiosque</strong> en plein écran (F11) et déconnectez votre session administrateur.</p>
          <Link href="/kiosque" className={buttonClass("secondary", "sm")}>Ouvrir le kiosque</Link>
        </CardBody>
      </Card>
    </div>
  );
}
