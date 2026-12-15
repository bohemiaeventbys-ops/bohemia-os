import { FileText, KeyRound, Upload, UserRound } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { listEmployeeDocs } from "@/lib/employee-docs";
import { formatDate } from "@/lib/dates";
import { changeMyPassword, saveMyInfo, uploadMyDoc } from "./actions";
import { MfaCard } from "./mfa-card";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Mon profil" };
export const dynamic = "force-dynamic";

type Priv = { cin: string | null; birth_date: string | null; address: string | null; emergency_name: string | null; emergency_phone: string | null; cnss_number: string | null; bank_rib: string | null };

/** Mon profil : mot de passe, mes coordonnées, mon contrat. Chacun ne voit que sa propre fiche. */
export default async function ProfilPage({ searchParams }: { searchParams: Promise<{ nouveau?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const me = s.employee;
  let p: Priv | null = null;
  try {
    const { data } = await createAdminClient().from("employee_private").select("cin, birth_date, address, emergency_name, emergency_phone, cnss_number, bank_rib").eq("employee_id", me.id).maybeSingle<Priv>();
    p = data;
  } catch { p = null; }
  const docs = await listEmployeeDocs(me.id);
  const { data: factors } = await (await createClient()).auth.mfa.listFactors();
  const mfaActive = !!factors?.totp?.some((f) => f.status === "verified");
  const sensitive = s.isAdmin || s.can("finance.view") || s.can("quotes.make") || s.can("employees.private") || s.can("employees.manage");

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-3xl font-bold tracking-tight">Mon profil</h1>
      {sp.nouveau === "1" && <p className="rounded-2xl bg-teal-50 px-4 py-3 font-semibold text-teal-700 ring-1 ring-teal-200">Choisissez votre nouveau mot de passe ci-dessous.</p>}

      <MfaCard active={mfaActive} recommended={sensitive} />

      {/* Le mot de passe ne se change que si on le demande : la case reste fermée (sauf lien « mot de passe oublié ») */}
      <details id="mot-de-passe" open={sp.nouveau === "1"} className="card group">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-[0.95rem] px-5 py-4 text-[16px] font-bold">
          <KeyRound className="h-5 w-5 text-plum-600" /> Changer mon mot de passe <span className="ms-auto text-sm font-semibold text-ink-400 group-open:hidden">Ouvrir</span>
        </summary>
        <CardBody>
          <ActionForm action={changeMyPassword} className="space-y-4">
            <Field label="Nouveau mot de passe (8 caractères minimum)"><Input name="password" type="password" autoComplete="new-password" required minLength={8} /></Field>
            <Field label="Encore une fois"><Input name="password2" type="password" autoComplete="new-password" required minLength={8} /></Field>
            <SubmitButton size="lg" className="w-full">Changer mon mot de passe</SubmitButton>
          </ActionForm>
        </CardBody>
      </details>

      <Card>
        <CardHeader icon={<UserRound />} tone="rose" title="Mes coordonnées" subtitle="Visibles par vous et la Direction seulement" />
        <CardBody>
          <ActionForm action={saveMyInfo} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Téléphone"><Input name="phone" type="tel" defaultValue={me.phone ?? ""} placeholder="06 00 00 00 00" /></Field>
              <Field label="CIN"><Input name="cin" defaultValue={p?.cin ?? ""} placeholder="BE123456" className="uppercase" autoComplete="off" /></Field>
              <Field label="Date de naissance"><Input name="birth_date" type="date" defaultValue={p?.birth_date ?? ""} /></Field>
              <Field label="Date d'entrée chez Bohemia"><Input name="hire_date" type="date" defaultValue={me.hire_date ?? ""} /></Field>
              <Field label="N° CNSS"><Input name="cnss_number" defaultValue={p?.cnss_number ?? ""} inputMode="numeric" autoComplete="off" /></Field>
              <Field label="RIB"><Input name="bank_rib" defaultValue={p?.bank_rib ?? ""} inputMode="numeric" autoComplete="off" /></Field>
              <Field label="Personne à prévenir"><Input name="emergency_name" defaultValue={p?.emergency_name ?? ""} placeholder="Ex. Fatima (mère)" /></Field>
              <Field label="Son téléphone"><Input name="emergency_phone" type="tel" defaultValue={p?.emergency_phone ?? ""} /></Field>
              <Field label="Adresse" className="sm:col-span-2"><Textarea name="address" rows={2} defaultValue={p?.address ?? ""} /></Field>
            </div>
            <SubmitButton size="lg" className="w-full">Enregistrer</SubmitButton>
          </ActionForm>
        </CardBody>
      </Card>

      <Card id="documents">
        <CardHeader icon={<FileText />} tone="teal" title="Mes documents" subtitle="CIN, attestation CNSS, contrat : prenez une photo ou choisissez un PDF. Une fois envoyé, seule la Direction peut le retirer." />
        <CardBody className="space-y-4">
          <ActionForm action={uploadMyDoc} className="space-y-3">
            <Field label="C'est quoi ?">
              <Select name="kind" defaultValue="cin"><option value="cin">CIN (recto / verso)</option><option value="cnss">Attestation CNSS</option><option value="contrat">Contrat</option><option value="autre">Autre document</option></Select>
            </Field>
            <label className="flex h-16 cursor-pointer items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-teal-200 bg-teal-50 text-[16px] font-bold text-teal-700">
              <Upload className="h-6 w-6" /> Prendre une photo ou choisir un fichier
              <input name="file" type="file" accept="image/*,application/pdf" className="sr-only" required />
            </label>
            <SubmitButton size="lg" className="w-full">Envoyer</SubmitButton>
          </ActionForm>
          {docs.length > 0 && (
            <ul className="divide-y divide-line rounded-2xl ring-1 ring-line">
              {docs.map((d) => (
                <li key={d.name}><a href={d.url ?? "#"} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-3 px-4 py-3 font-semibold hover:bg-sand-50">
                  <span className="flex items-center gap-2"><FileText className="h-5 w-5 text-teal-700" />{d.kind}</span><span className="text-sm font-normal text-ink-400">{d.date ? formatDate(d.date) : ""}</span>
                </a></li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
