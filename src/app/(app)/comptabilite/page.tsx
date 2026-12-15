import { requireSession } from "@/lib/auth";
import { HubPage } from "@/components/hub-page";
import { COMPTA_TILES } from "@/lib/hubs";

export const metadata = { title: "Comptabilité et facturation" };

export default async function Comptabilite() {
  const s = await requireSession();
  return <HubPage s={s} title="Comptabilité et facturation" subtitle="Factures, achats, banque et caisses. Chacun voit ce qui lui est autorisé." tiles={COMPTA_TILES} />;
}
