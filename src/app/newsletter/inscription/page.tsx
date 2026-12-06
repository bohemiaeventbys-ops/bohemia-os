import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { subscribe } from "./actions";

export const metadata = { title: "Newsletter · Bohemia" };

/** Inscription volontaire : la case d'accord est obligatoire, la date et la provenance sont enregistrées. */
export default function Subscribe() {
  return (
    <main className="min-h-dvh bg-ivory px-4 py-10">
      <div className="mx-auto max-w-md space-y-5">
        <header className="text-center"><p className="font-display text-3xl font-semibold tracking-[0.18em]">BOHEMIA</p><p className="text-sm text-ink-500">Nos idées déco et nos nouveautés, quelques fois par an.</p></header>
        <ActionForm action={subscribe} resetOnSuccess className="card space-y-3 p-5">
          <label className="block"><span className="label">Votre e-mail</span><input name="email" type="email" required className="field h-12" /></label>
          <label className="block"><span className="label">Prénom</span><input name="first_name" className="field h-12" /></label>
          <label className="block"><span className="label">Ville</span><input name="city" className="field h-12" /></label>
          <fieldset><span className="label">Ce qui vous intéresse</span>
            <label className="flex items-center gap-2 py-1"><input type="checkbox" name="brand_events" defaultChecked className="h-5 w-5" /> Bohemia Events (mariages, réceptions, entreprises)</label>
            <label className="flex items-center gap-2 py-1"><input type="checkbox" name="brand_birthdays" defaultChecked className="h-5 w-5" /> Bohemia Birthdays (anniversaires)</label>
          </fieldset>
          <label className="flex items-start gap-2 rounded-xl bg-sage-50 p-3 text-sm"><input type="checkbox" name="consent" required className="mt-0.5 h-5 w-5" /> J&apos;accepte de recevoir les newsletters de Bohemia. Je peux me désabonner à tout moment en un clic.</label>
          <input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden />
          <SubmitButton size="lg" className="w-full">Je m&apos;inscris</SubmitButton>
        </ActionForm>
      </div>
    </main>
  );
}
