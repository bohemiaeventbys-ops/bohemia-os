import { FieldApp } from "@/components/terrain/field-app";
import { PasteImage } from "@/components/ui/paste-image";

export const metadata = { title: "Terrain hors connexion" };

/** Écran du terrain qui s'ouvre aussi en mode avion : tout vient du téléphone (dossiers téléchargés + file d'envoi). */
export default function HorsLignePage() {
  return <><FieldApp /><PasteImage /></>;
}
