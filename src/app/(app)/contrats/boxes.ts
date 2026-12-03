/** Cases du contrat, dans l'ordre du modèle Bohemia (« Contrat de prestation & location »). */
const KEYS = ["societe", "client", "evenement", "date", "adresse", "theme", "devis", "prestations", "stands", "livraison", "animation", "reprise", "total", "fait"] as const;
export type BoxKey = (typeof KEYS)[number];

export const CONTRACT_BOXES: { key: BoxKey; label: string; wide?: boolean; rows?: number }[] = [
  { key: "societe", label: "Raison sociale / adresse / ICE-RC / contact (enseigne Bohemia Events)", wide: true },
  { key: "client", label: "Nom du client / téléphone / e-mail", wide: true },
  { key: "evenement", label: "Événement / prénom / âge" },
  { key: "date", label: "Date de la prestation" },
  { key: "adresse", label: "Adresse complète du lieu", wide: true },
  { key: "theme", label: "Thème / couleurs validées" },
  { key: "devis", label: "Devis + visuel validés : références et dates" },
  { key: "prestations", label: "Prestations / décor / fleurs (naturelles ou artificielles) / quantités / gâteau et parts", wide: true, rows: 3 },
  { key: "stands", label: "Stands : type + nombre de personnes par stand + durée de service", wide: true, rows: 2 },
  { key: "livraison", label: "Date livraison / installation : créneau de ... à ..." },
  { key: "animation", label: "Événement / DJ / animation : de ... à ..." },
  { key: "reprise", label: "Reprise matériel : date et créneau" },
  { key: "total", label: "Total TTC (DH) / acompte 50 % / solde 50 %" },
  { key: "fait", label: "Fait à / le" },
];
