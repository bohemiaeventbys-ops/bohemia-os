import { BrandPanel } from "@/components/layout/brand-panel";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input } from "@/components/ui/field";
import { verifyLoginCode, signOutFromCheck } from "./actions";

export const metadata = { title: "Code de vérification" };
export const dynamic = "force-dynamic";

export default async function VerificationPage({ searchParams }: { searchParams: Promise<{ suite?: string }> }) {
  const sp = await searchParams;
  return (
    <BrandPanel title="Code de vérification" subtitle="Ouvrez votre application d'authentification et tapez le code à 6 chiffres.">
      <ActionForm action={verifyLoginCode} className="space-y-4">
        <input type="hidden" name="suite" value={sp.suite ?? ""} />
        <Field label="Code"><Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required autoFocus className="text-center text-2xl tracking-[0.4em]" /></Field>
        <SubmitButton className="w-full" size="lg">Valider</SubmitButton>
      </ActionForm>
      <ActionForm action={signOutFromCheck} className="mt-6 text-center">
        <button className="text-[15px] font-semibold text-ink-500 underline">Ce n&apos;est pas moi : se déconnecter</button>
      </ActionForm>
    </BrandPanel>
  );
}
