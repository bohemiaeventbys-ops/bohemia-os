import Link from "next/link";
import { headers } from "next/headers";
import { AlarmClock, FileDown, MessageCircle, PhoneCall } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/auth";
import { formatDate, formatDateTime, formatDayLong } from "@/lib/dates";
import { TEMPLATES, TEMPLATE_LABEL, telLink, templateText, type TemplateKey } from "@/lib/whatsapp";
import type { EventRow } from "@/lib/types";
import { saveDeliverySlot } from "../../appels/actions";
import { DoneButton } from "../../appels/done-button";
import { WaTemplates } from "./wa-templates";

/**
 * Suivi commercial depuis la fiche événement : appeler, noter, rappels, PDF du devis et du contrat,
 * messages WhatsApp prêts à copier. Rien n'est envoyé par e-mail.
 */
export async function ClientFollowCard({ e, s }: { e: EventRow & { track_token?: string | null; delivery_slot?: string | null; delivery_confirmed_at?: string | null; design_started_at?: string | null }; s: Session }) {
  const supabase = await createClient();
  const seesDocs = s.can("finance.view") || s.can("quotes.make");
  const [{ data: quotes }, { data: contracts }, { data: proofs }, { data: fu }, { data: client }] = await Promise.all([
    seesDocs ? supabase.from("quotes").select("id, number, status, issue_date").eq("event_id", e.id).neq("status", "annule").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    seesDocs ? supabase.from("contracts").select("id, number, status").eq("event_id", e.id).neq("status", "annule").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    supabase.from("design_proofs").select("id, title, version, status, share_token").eq("event_id", e.id).eq("status", "a_valider").order("created_at", { ascending: false }).limit(1),
    supabase.from("client_followups").select("*").eq("event_id", e.id).order("created_at", { ascending: false }).limit(15),
    e.client_id ? supabase.from("clients").select("name, contact_name, phone, whatsapp").eq("id", e.client_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const phone = (client?.whatsapp as string | null) ?? (client?.phone as string | null) ?? e.client_phone;
  const firstName = ((client?.contact_name as string | null) ?? e.client_name ?? "").trim().split(/\s+/)[0] || null;
  const trackUrl = `${origin}/suivi/${e.track_token}`;
  const pending = proofs?.[0];
  const data = {
    firstName, eventName: e.name, eventDate: e.event_date ? formatDayLong(e.event_date) : "date à confirmer", slot: e.delivery_slot ?? null,
    validationUrl: pending ? `${origin}/validation/${pending.share_token}` : null, trackUrl,
    brand: (e.event_type === "anniversaire" ? "Bohemia Birthdays" : "Bohemia Events") as "Bohemia Events" | "Bohemia Birthdays",
  };
  const texts = Object.fromEntries(TEMPLATES.map((t) => [t.key, templateText(t.key, data)])) as Record<TemplateKey, string>;
  const sentAt = (k: string) => (fu ?? []).find((f) => f.kind === "whatsapp" && f.template === k && f.done_at)?.done_at as string | undefined;

  return (
    <Card>
      <div id="cliente" className="scroll-mt-24" />
      <CardHeader icon={<PhoneCall />} tone="teal" title="Cliente : appels & WhatsApp"
        subtitle={phone ? `${firstName ?? "Cliente"} · ${phone}` : "Ajoutez le numéro de la cliente sur la fiche"} />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {phone ? <a href={telLink(phone)} className="flex min-h-14 flex-col items-center justify-center rounded-2xl bg-teal-600 px-2 text-center text-sm font-bold text-white"><PhoneCall className="h-5 w-5" /> Appeler</a>
            : <span className="flex min-h-14 items-center justify-center rounded-2xl bg-sand-100 text-sm text-ink-400">Pas de numéro</span>}
          <Link href={`/appels/nouveau?event=${e.id}`} className="flex min-h-14 flex-col items-center justify-center rounded-2xl bg-olive-700 px-2 text-center text-sm font-bold text-white"><PhoneCall className="h-5 w-5" /> Noter un appel</Link>
          <Link href={`/appels/nouveau?type=rappel&event=${e.id}`} className="flex min-h-14 flex-col items-center justify-center rounded-2xl bg-plum-600 px-2 text-center text-sm font-bold text-white"><AlarmClock className="h-5 w-5" /> À rappeler</Link>
        </div>

        {seesDocs && ((quotes ?? []).length > 0 || (contracts ?? []).length > 0) && (
          <div className="flex flex-wrap gap-2">
            {(quotes ?? []).slice(0, 3).map((q) => (
              <a key={q.id} href={`/api/pdf/devis/${q.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-rose-600 px-4 font-bold text-white"><FileDown className="h-5 w-5" /> Devis {q.number} (PDF)</a>
            ))}
            {(contracts ?? []).slice(0, 2).map((c) => (
              <a key={c.id} href={`/api/pdf/contrat/${c.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-plum-600 px-4 font-bold text-white"><FileDown className="h-5 w-5" /> Contrat {c.number} (PDF)</a>
            ))}
          </div>
        )}

        <ActionForm action={saveDeliverySlot} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={e.id} />
          <label className="min-w-0 flex-1"><span className="label">Créneau de livraison annoncé</span>
            <input name="slot" defaultValue={e.delivery_slot ?? ""} placeholder="Ex. samedi 12 déc, entre 9h et 11h" className="field h-12" /></label>
          <SubmitButton variant="secondary">OK</SubmitButton>
          {e.delivery_confirmed_at && <p className="w-full text-sm font-semibold text-sage-700">✓ Créneau confirmé à la cliente le {formatDate(e.delivery_confirmed_at.slice(0, 10))}</p>}
        </ActionForm>

        <WaTemplates eventId={e.id} phone={phone} texts={texts}
          sent={Object.fromEntries(TEMPLATES.map((t) => [t.key, sentAt(t.key) ?? null]))} hasPendingDesign={!!pending} />

        {(fu ?? []).length > 0 && (
          <div>
            <p className="mb-1 text-sm font-bold">Historique avec la cliente</p>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {(fu ?? []).map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="text-lg">{f.kind === "whatsapp" ? "💬" : f.kind === "rappel" ? "⏰" : "📞"}</span>
                  <span className="min-w-0 flex-1">
                    <b>{f.kind === "whatsapp" ? TEMPLATE_LABEL[f.template ?? ""] ?? "WhatsApp" : f.kind === "rappel" ? "À rappeler" : "Appel"}</b>
                    {f.next_action && <> · {f.next_action}</>}
                    {f.agreed && <span className="text-ink-500"> · convenu : {f.agreed}</span>}
                    <span className="block text-xs text-ink-400">{f.done_at ? `Fait le ${formatDateTime(f.done_at)}` : f.due_at ? `Pour le ${formatDateTime(f.due_at)}` : formatDateTime(f.created_at)}</span>
                  </span>
                  {f.kind !== "whatsapp" && <DoneButton id={f.id} done={!!f.done_at} />}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs text-ink-400"><MessageCircle className="inline h-3.5 w-3.5" /> La cliente suit son dossier sans compte : <a href={trackUrl} target="_blank" rel="noreferrer" className="underline">voir son lien</a>. Aucun e-mail ne lui est envoyé.</p>
      </CardBody>
    </Card>
  );
}
