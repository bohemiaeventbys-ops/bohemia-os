import { requireSession } from "@/lib/auth";
import { HubPage } from "@/components/hub-page";
import { COMPTA_TILES } from "@/lib/hubs";

export const metadata = { title: "Comptabilité" };

export default async function Comptabilite() {
  const s = await requireSession();
  return <HubPage s={s} title="Comptabilité" subtitle="Devis, factures, caisse, dépenses et justificatifs. Chacun voit ce qui lui est autorisé." tiles={COMPTA_TILES} />;
}
