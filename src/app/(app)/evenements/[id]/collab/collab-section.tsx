import { Camera, FileText, Handshake, Lock, Wallet } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Textarea } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { PROOF_BUCKET } from "@/lib/clients";
import { formatDate } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import type { Session } from "@/lib/auth";
import { RemovePhoto, SectionUpload } from "../design-sections";
import { saveCollab } from "./actions";
import { collabSchedule, type Collab } from "@/lib/collab";

export async function CollabSection({ eventId, s, canEditPhotos }: { eventId: string; s: Session; canEditPhotos: boolean }) {
  const money = s.can("finance.view") || s.can("quotes.make");
  const supabase = await createClient();
  const [{ data: c }, { data: ph }] = await Promise.all([
    money ? supabase.from("event_collabs").select("*").eq("event_id", eventId).maybeSingle<Collab>() : Promise.resolve({ data: null }),
    supabase.from("event_design_photos").select("id, file_path").eq("event_id", eventId).eq("section", "collab").order("created_at"),
  ]);
  const photos = (ph ?? []) as { id: string; file_path: string }[];
  const urls = await signedUrls(supabase, PROOF_BUCKET, photos.map((p) => p.file_path));
  const col: Collab = c ?? { event_id: eventId, instagram: null, total_cost: 0, client_amount: 0, pct1: 50, pct2: 30, pct3: 20, paid1_on: null, paid2_on: null, paid3_on: null, our_work: null, her_part: null, terms: null, signed_on: null };
  const sched = collabSchedule(col);
  const paid = sched.filter((x) => x.paid).reduce((a, x) => a + x.amount, 0);
  const offered = Math.max(Number(col.total_cost) - Number(col.client_amount), 0);

  return (
    <div className="space-y-5">
      {money && (
        <Card className="border-ochre-200">
          <CardHeader icon={<Wallet />} tone="ochre" title={<span className="flex items-center gap-2">Paiement <Lock className="h-4 w-4 text-ochre-700" /></span>}
            subtitle="Coût total de la prestation et part payée par la cliente, en 3 fois" />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              <div className="rounded-xl bg-sand-50 p-2"><p className="text-xs text-ink-500">Coût total</p><p className="num font-bold">{formatMAD(col.total_cost)}</p></div>
              <div className="rounded-xl bg-sand-50 p-2"><p className="text-xs text-ink-500">Payé par la cliente</p><p className="num font-bold">{formatMAD(col.client_amount)}</p></div>
              <div className="rounded-xl bg-plum-50 p-2"><p className="text-xs text-ink-500">Offert par Bohemia</p><p className="num font-bold">{formatMAD(offered)}</p></div>
              <div className={`rounded-xl p-2 ${Number(col.client_amount) - paid > 0 ? "bg-clay-50" : "bg-sage-50"}`}><p className="text-xs text-ink-500">Reste à payer</p><p className={`num font-bold ${Number(col.client_amount) - paid > 0 ? "text-clay-700" : "text-sage-700"}`}>{formatMAD(Math.max(Number(col.client_amount) - paid, 0))}</p></div>
            </div>
            <ul className="grid gap-2 sm:grid-cols-3">
              {sched.map((x) => (
                <li key={x.n} className={`rounded-xl p-3 ring-1 ${x.paid ? "bg-sage-50 ring-sage-200" : "bg-paper ring-line"}`}>
                  <p className="text-sm font-semibold text-ink-600">{x.n === 1 ? "1er versement" : x.n === 2 ? "2e versement" : "Solde"} · {x.pct} %</p>
                  <p className="num text-lg font-bold">{formatMAD(x.amount)}</p>
                  <p className={`text-sm font-semibold ${x.paid ? "text-sage-700" : "text-clay-700"}`}>{x.paid ? `Payé le ${formatDate(x.paid)}` : "À payer"}</p>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      {money && (
        <Card>
          <CardHeader icon={<Handshake />} tone="rose" title="La collaboration" subtitle="Ce qu'on lui fait, ce qu'elle publie, le contrat" />
          <CardBody>
            <ActionForm action={saveCollab} className="space-y-4">
              <input type="hidden" name="event_id" value={eventId} />
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Instagram"><Input name="instagram" defaultValue={col.instagram ?? ""} placeholder="@compte" /></Field>
                <Field label="Coût total de la prestation (DH)"><Input name="total_cost" inputMode="decimal" defaultValue={col.total_cost ? String(col.total_cost) : ""} placeholder="0" /></Field>
                <Field label="Payé par la cliente (DH)"><Input name="client_amount" inputMode="decimal" defaultValue={col.client_amount ? String(col.client_amount) : ""} placeholder="0" /></Field>
              </div>
              <fieldset className="grid gap-3 sm:grid-cols-3">
                <legend className="mb-1 text-sm font-semibold text-ink-600">Échéancier (total 100 %)</legend>
                {([1, 2, 3] as const).map((n) => (
                  <div key={n} className="grid grid-cols-[5.5rem_1fr] gap-2 rounded-xl bg-sand-50 p-2">
                    <Field label={n === 3 ? "Solde %" : `${n === 1 ? "1er" : "2e"} %`}><Input name={`pct${n}`} type="number" min={0} max={100} inputMode="numeric" defaultValue={String(col[`pct${n}`])} /></Field>
                    <Field label="Payé le"><Input name={`paid${n}_on`} type="date" defaultValue={col[`paid${n}_on`] ?? ""} /></Field>
                  </div>
                ))}
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Ce qu'on lui fait"><Textarea name="our_work" rows={5} defaultValue={col.our_work ?? ""} placeholder={"Ex. décor anniversaire thème Stitch\nstand crêpes\nwelcome board"} /></Field>
                <Field label="Ce qu'elle publie en échange"><Textarea name="her_part" rows={5} defaultValue={col.her_part ?? ""} placeholder={"Ex. 1 reel + 3 stories\nmention @bohemia.birthdays\nphotos partagées"} /></Field>
                <Field label="Conditions particulières (contrat)"><Textarea name="terms" rows={3} defaultValue={col.terms ?? ""} placeholder="Ex. publication dans les 7 jours" /></Field>
                <Field label="Contrat signé le"><Input name="signed_on" type="date" defaultValue={col.signed_on ?? ""} /></Field>
              </div>
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="lg">Enregistrer la collaboration</SubmitButton>
                {c && <a href={`/api/pdf/collab/${eventId}`} className={buttonClass("secondary", "lg")}><FileText className="h-4 w-4" /> Contrat de collaboration (PDF)</a>}
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader icon={<Camera />} tone="sage" title="Photos" subtitle="Les photos à lui envoyer et tout ce qu'on prépare pour elle" />
        <CardBody className="space-y-3">
          {photos.length > 0 ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {photos.map((p) => (
                <div key={p.id} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {urls.get(p.file_path) ? <a href={urls.get(p.file_path)} target="_blank" rel="noreferrer" download><img loading="lazy" src={urls.get(p.file_path)} alt="Photo de la collaboration" className="aspect-square w-full rounded-xl bg-white object-cover" /></a> : <div className="aspect-square rounded-xl bg-white" />}
                  {canEditPhotos && <RemovePhoto eventId={eventId} id={p.id} />}
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-ink-500">Pas encore de photo.</p>}
          {canEditPhotos && <SectionUpload eventId={eventId} section="collab" btn="bg-sage-700" />}
        </CardBody>
      </Card>
    </div>
  );
}
