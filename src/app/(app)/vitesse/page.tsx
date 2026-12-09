import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ClientTimings } from "./client-timings";

export const metadata = { title: "Vitesse" };
export const dynamic = "force-dynamic";

const ms = (t: number) => Math.round(performance.now() - t);

/** Mesure de vitesse : combien de temps le serveur attend la base. Aucune donnée personnelle affichée. */
export default async function VitessePage() {
  const t0 = performance.now();
  await requireSession();
  const session = ms(t0);
  const supabase = await createClient();
  const db: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    await supabase.from("company_settings").select("id").limit(1);
    db.push(ms(t));
  }
  const auth: number[] = [];
  for (let i = 0; i < 2; i++) {
    const t = performance.now();
    await supabase.auth.getUser();
    auth.push(ms(t));
  }
  const rows: [string, string][] = [
    ["Serveur (région)", process.env.VERCEL_REGION ?? "?"],
    ["Base : 1 question (5 essais)", db.map((d) => `${d} ms`).join(" · ")],
    ["Connexion : vérification (2 essais)", auth.map((d) => `${d} ms`).join(" · ")],
    ["Session (début de page)", `${session} ms`],
    ["Total serveur", `${ms(t0)} ms`],
  ];
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">Vitesse</h1>
      <p className="text-ink-500">Faites une capture de cet écran et envoyez-la.</p>
      <table className="block w-full overflow-x-auto rounded-2xl lg:table border border-line bg-paper text-sm">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-b border-line last:border-0"><td className="p-3 font-medium">{k}</td><td className="p-3 font-mono">{v}</td></tr>
          ))}
        </tbody>
      </table>
      <ClientTimings />
    </div>
  );
}
