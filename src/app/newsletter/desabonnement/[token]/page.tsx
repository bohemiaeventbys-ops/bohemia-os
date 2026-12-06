import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Désabonnement · Bohemia", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Désabonnement en un clic depuis le lien de la newsletter. */
export default async function Unsubscribe({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let email: string | null = null;
  if (/^[a-f0-9]{36}$/.test(token)) {
    const { data } = await createAdminClient().rpc("newsletter_unsubscribe", { p_token: token });
    email = (data as string | null) ?? null;
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-ivory p-6">
      <div className="card max-w-md space-y-3 p-6 text-center">
        <p className="font-display text-2xl font-semibold tracking-[0.18em]">BOHEMIA</p>
        {email ? <><h1 className="text-xl font-bold">C&apos;est fait.</h1><p>L&apos;adresse <b>{email}</b> ne recevra plus nos newsletters.</p></>
          : <p>Ce lien n&apos;est pas valide. Écrivez-nous sur WhatsApp si vous souhaitez vous désabonner.</p>}
      </div>
    </main>
  );
}
