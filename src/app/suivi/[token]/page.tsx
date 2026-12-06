import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, formatDayLong } from "@/lib/dates";
import { PROOF_BUCKET } from "@/lib/clients";
import { waLink } from "@/lib/whatsapp";

export const metadata = { title: "Suivi de votre dossier · Bohemia", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const BIRTHDAYS_WA = "+212660408272";

/** Suivi du dossier par la cliente, sans compte : le lien secret suffit. Aucun prix n'est affiché. */
export default async function Tracking({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{36}$/.test(token)) notFound();
  const admin = createAdminClient();
  const { data: e } = await admin.from("events")
    .select("id, name, event_date, event_type, status, address, delivery_slot, delivery_confirmed_at, design_started_at, delivered_at, installed_at")
    .eq("track_token", token).maybeSingle();
  if (!e || e.status === "annule") notFound();
  const [{ data: quotes }, { data: contracts }, { data: proofs }, { data: company }] = await Promise.all([
    admin.from("quotes").select("status, sent_at").eq("event_id", e.id).neq("status", "annule"),
    admin.from("contracts").select("status").eq("event_id", e.id).neq("status", "annule"),
    admin.from("design_proofs").select("title, version, status, share_token, decided_at, file_path, preview_path, created_at").eq("event_id", e.id).neq("status", "annule").order("created_at", { ascending: false }),
    admin.from("company_settings").select("phone").maybeSingle(),
  ]);
  const birthdays = e.event_type === "anniversaire";
  const brand = birthdays ? "Bohemia Birthdays" : "Bohemia Events";
  const quoteSent = (quotes ?? []).some((q) => ["envoye", "accepte"].includes(q.status as string));
  const confirmed = ["confirme", "en_preparation", "pret", "realise", "cloture"].includes(e.status as string) || (quotes ?? []).some((q) => q.status === "accepte") || (contracts ?? []).some((c) => c.status === "signe");
  const pending = (proofs ?? []).find((p) => p.status === "a_valider");
  const validated = (proofs ?? []).find((p) => p.status === "valide");
  const started = !!e.design_started_at || (proofs ?? []).length > 0;
  let preview: string | null = null;
  if (validated) {
    const path = (validated.preview_path as string | null) ?? (/\.pdf$/i.test(validated.file_path as string) ? null : (validated.file_path as string));
    if (path) preview = (await admin.storage.from(PROOF_BUCKET).createSignedUrl(path, 3600)).data?.signedUrl ?? null;
  }
  const steps: { label: string; done: boolean; detail?: string | null; link?: { href: string; label: string } }[] = [
    { label: "Demande reçue", done: true },
    { label: "Devis envoyé", done: quoteSent || confirmed },
    { label: "Dossier confirmé", done: confirmed },
    { label: "Conception du décor commencée", done: started },
    pending && !validated
      ? { label: "Design à valider", done: false, detail: "Votre design est prêt : regardez-le et validez-le.", link: { href: `/validation/${pending.share_token}`, label: "Voir et valider le design" } }
      : { label: "Design validé", done: !!validated, detail: validated ? `Version ${validated.version} validée le ${formatDate((validated.decided_at as string | null)?.slice(0, 10))}` : null },
    { label: "Créneau de livraison confirmé", done: !!e.delivery_confirmed_at, detail: e.delivery_slot ? `Créneau : ${e.delivery_slot}` : null },
    { label: "Décor installé", done: !!e.installed_at },
  ];
  const contact = birthdays ? BIRTHDAYS_WA : ((company?.phone as string | null) ?? BIRTHDAYS_WA);

  return (
    <main className="min-h-dvh bg-ivory px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-xl space-y-6">
        <header className="text-center">
          <p className="font-display text-3xl font-semibold tracking-[0.18em]">BOHEMIA</p>
          <p className="text-[11px] uppercase tracking-[0.35em] text-ink-400">{birthdays ? "Birthdays" : "Events"}</p>
        </header>
        <div className="card overflow-hidden">
          <div className="bg-rose-50 px-5 py-4">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-rose-600">Suivi de votre dossier</p>
            <h1 className="mt-1 text-2xl font-bold">{e.name}</h1>
            <p className="text-ink-500">{formatDayLong(e.event_date as string)}</p>
          </div>
          <ol className="divide-y divide-line">
            {steps.map((st, i) => (
              <li key={i} className="flex gap-3 px-5 py-4">
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${st.done ? "bg-sage-600 text-white" : "bg-sand-100 text-ink-400"}`}>{st.done ? "✓" : i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className={`font-semibold ${st.done ? "text-ink" : "text-ink-500"}`}>{st.label}</p>
                  {st.detail && <p className="text-sm text-ink-500">{st.detail}</p>}
                  {st.link && <a href={st.link.href} className="mt-2 inline-flex min-h-12 items-center rounded-xl bg-rose-600 px-4 font-bold text-white">{st.link.label}</a>}
                </div>
              </li>
            ))}
          </ol>
          {preview && (
            <div className="border-t border-line p-5">
              <p className="mb-2 text-sm font-semibold">Votre design validé</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Design validé" className="w-full rounded-xl object-contain" />
            </div>
          )}
        </div>
        <a href={waLink(contact, `Bonjour, je vous écris au sujet de mon dossier « ${e.name} ».`)} target="_blank" rel="noreferrer"
          className="flex min-h-14 items-center justify-center rounded-2xl bg-sage-600 text-lg font-bold text-white">💬 Nous écrire sur WhatsApp</a>
        <p className="text-center text-xs text-ink-400">{brand} · Ce lien est personnel : ne le partagez pas.</p>
      </div>
    </main>
  );
}
