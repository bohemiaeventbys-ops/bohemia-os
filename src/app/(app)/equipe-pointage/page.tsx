import { requireSession } from "@/lib/auth";
import { HubPage } from "@/components/hub-page";
import { TEAM_TILES } from "@/lib/hubs";

export const metadata = { title: "Équipe et pointage" };

export default async function EquipePointage() {
  const s = await requireSession();
  return <HubPage s={s} title="Équipe et pointage" subtitle="Pointage, heures travaillées, heures sup. et paie, selon vos droits." tiles={TEAM_TILES} />;
}
