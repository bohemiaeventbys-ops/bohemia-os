import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { formatDateTime } from "@/lib/dates";
import { BRANDS, EVENT_TYPES_NL, NL_STATUS, renderNewsletterHtml } from "@/lib/newsletter";
import { mailConfigured } from "@/lib/newsletter-mail";
import { saveCampaign } from "../actions";
import { ApproveSend } from "../buttons";

export const metadata = { title: "Newsletter" };
export const dynamic = "force-dynamic";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requirePerm(["newsletter.edit", "newsletter.approve", "finance.view"]);
  const supabase = await createClient();
  const { data: k } = await supabase.from("newsletter_campaigns").select("*").eq("id", id).maybeSingle();
  if (!k) notFound();
  const [{ data: rec }, { data: sends }, { count: excluded }] = await Promise.all([
    supabase.rpc("newsletter_recipients", { p_campaign: id }),
    supabase.from("newsletter_sends").select("email, status, error, sent_at").eq("campaign_id", id).order("email").limit(1000),
    supabase.from("newsletter_contacts").select("id", { count: "exact", head: true }).not("unsubscribed_at", "is", null),
  ]);
  const editable = k.status === "brouillon" || k.status === "a_valider";
  const canApprove = s.can("newsletter.approve") || s.can("finance.view");
  const preview = renderNewsletterHtml(k, { firstName: "Salma", unsubscribeUrl: "#desabonnement" });
  const recipients = (rec ?? []) as { email: string }[];
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/newsletters" className="link text-sm">← Newsletters</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{k.title}</h1>
        <span className={`rounded-full px-3 py-1 text-sm font-bold ${NL_STATUS[k.status].cls}`}>{NL_STATUS[k.status].label}</span>
        {k.is_test && <span className="rounded-full bg-mist-100 px-3 py-1 text-sm font-bold text-mist-700">TEST : aucun e-mail ne part</span>}
      </div>
      {editable ? (
        <Card>
          <CardHeader tone="rose" title="Brouillon" subtitle="Texte simple. Laissez une ligne vide entre deux paragraphes. {prenom} = prénom de l'abonné." />
          <CardBody>
            <ActionForm action={saveCampaign} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={k.id} />
              <label><span className="label">Nom interne</span><input name="title" defaultValue={k.title} className="field h-12" /></label>
              <label><span className="label">Marque</span><select name="brand" defaultValue={k.brand} className="field h-12"><option value="events">Bohemia Events</option><option value="birthdays">Bohemia Birthdays</option></select></label>
              <label className="sm:col-span-2"><span className="label">Objet de l&apos;e-mail</span><input name="subject" defaultValue={k.subject} className="field h-12" /></label>
              <label className="sm:col-span-2"><span className="label">Texte</span><textarea name="body" rows={10} defaultValue={k.body} className="field text-base" /></label>
              <label><span className="label">Filtre ville (facultatif)</span><input name="filter_city" defaultValue={k.filter_city ?? ""} className="field h-12" /></label>
              <label><span className="label">Filtre type d&apos;événement</span><select name="filter_event_type" defaultValue={k.filter_event_type ?? ""} className="field h-12"><option value="">Tous</option>{Object.entries(EVENT_TYPES_NL).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
              <SubmitButton size="lg" variant="secondary">Enregistrer le brouillon</SubmitButton>
              {k.status === "brouillon" && <SubmitButton size="lg" name="submit_for_review" value="1">Demander la validation</SubmitButton>}
            </ActionForm>
          </CardBody>
        </Card>
      ) : (
        <p className="text-sm text-ink-500">Validée {k.approved_at ? `le ${formatDateTime(k.approved_at)}` : ""}. Le texte ne peut plus changer.</p>
      )}

      <Card>
        <CardHeader tone="plum" title="Aperçu" subtitle={`Objet : ${k.subject || "—"} · ${BRANDS[k.brand as "events"]}`} />
        <iframe title="Aperçu" srcDoc={preview} sandbox="" className="h-[520px] w-full rounded-b-2xl bg-white" />
      </Card>

      <Card>
        <CardHeader tone="teal" title={`Destinataires : ${k.status === "envoyee" || k.status === "envoi" ? (sends ?? []).length : recipients.length}`}
          subtitle={`Abonnés avec accord, filtres appliqués. ${excluded ?? 0} désabonné(s) exclu(s) d'office.`} />
        <CardBody className="space-y-3">
          <ApproveSend id={k.id} status={k.status} isTest={k.is_test} mailReady={mailConfigured()} canApprove={canApprove} />
          <ul className="max-h-72 divide-y divide-line overflow-auto rounded-xl border border-line text-sm">
            {(k.status === "envoyee" || k.status === "envoi" ? (sends ?? []) : recipients).map((r: { email: string; status?: string; error?: string | null; sent_at?: string | null }) => (
              <li key={r.email} className="flex justify-between gap-2 px-3 py-2"><span>{r.email}</span>{r.status && <span className="text-xs font-semibold">{r.status === "envoye" ? `✓ envoyé ${r.sent_at ? formatDateTime(r.sent_at) : ""}` : r.status === "simule" ? "test (non envoyé)" : r.status === "erreur" ? `⚠ ${r.error}` : "en attente"}</span>}</li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}
