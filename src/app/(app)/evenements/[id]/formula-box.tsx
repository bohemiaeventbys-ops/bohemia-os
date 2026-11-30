import { Cake } from "lucide-react";
import { PhotoStrip } from "@/components/ui/photo-strip";
import { createClient } from "@/lib/supabase/server";
import { formulaPhotos, loadFormulaPacks } from "@/lib/formulas";

/** Anniversaire formule : la formule choisie (gâteau + déco), le nombre d'enfants et ce qui est inclus. Sans prix. */
export async function FormulaBox({ formulaId, kids, photos = true }: { formulaId?: string | null; kids?: number | null; photos?: boolean }) {
  if (!formulaId) return null;
  const supabase = await createClient();
  const f = (await loadFormulaPacks(supabase)).find((p) => p.id === formulaId);
  if (!f) return null;
  return (
    <div className="break-inside-avoid rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-200">
      <p className="flex items-center gap-2 text-lg font-bold"><Cake className="h-5 w-5 text-rose-700" /> Formule {f.name}{kids ? <span className="font-semibold text-ink-600"> · {kids} enfants</span> : null}</p>
      <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        {f.included.map((s) => <p key={s.section}><b>{s.section}</b> : {s.items.join(", ")}</p>)}
      </div>
      {photos && <div className="mt-3"><PhotoStrip photos={formulaPhotos(f.code)} alt={f.name} /></div>}
    </div>
  );
}
