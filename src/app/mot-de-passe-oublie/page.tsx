import Link from "next/link";
import { BrandPanel } from "@/components/layout/brand-panel";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input } from "@/components/ui/field";
import { sendReset } from "./actions";

export const metadata = { title: "Mot de passe oublié" };

export default function ForgotPage() {
  return (
    <BrandPanel title="Mot de passe oublié" subtitle="On vous envoie un lien par email pour en choisir un nouveau.">
      <ActionForm action={sendReset} className="space-y-4">
        <Field label="Votre email"><Input name="email" type="email" autoComplete="email" required autoFocus /></Field>
        <SubmitButton className="w-full" size="lg">Recevoir le lien</SubmitButton>
      </ActionForm>
      <p className="mt-6 text-center"><Link href="/connexion" className="link font-semibold">← Retour à la connexion</Link></p>
    </BrandPanel>
  );
}
