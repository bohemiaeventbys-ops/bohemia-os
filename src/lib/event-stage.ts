/** Étape d'un événement, d'après ce que l'équipe a marqué. */
export type Stage = "creation" | "livraison" | "installe" | "desinstalle";
type E = { delivered_at?: string | null; installed_at?: string | null; uninstalled_at?: string | null };

export function eventStage(e: E): Stage {
  if (e.uninstalled_at) return "desinstalle";
  if (e.installed_at) return "installe";
  if (e.delivered_at) return "livraison";
  return "creation";
}

export const STAGES: { key: Stage; label: string; ar: string; emoji: string; cls: string }[] = [
  { key: "creation", label: "En cours de création", ar: "كيتصاوب", emoji: "🎨", cls: "bg-plum-100 text-plum-700" },
  { key: "livraison", label: "En cours de livraison", ar: "فالتوصيل", emoji: "🚚", cls: "bg-mist-100 text-mist-700" },
  { key: "installe", label: "Installé", ar: "تركب", emoji: "✅", cls: "bg-sage-600 text-white" },
  { key: "desinstalle", label: "Désinstallé", ar: "تفكك", emoji: "📦", cls: "bg-sage-700 text-white" },
];
export const stageInfo = (s: Stage) => STAGES.find((x) => x.key === s)!;
