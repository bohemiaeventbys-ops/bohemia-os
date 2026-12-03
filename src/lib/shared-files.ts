export const FILE_SECTIONS = [
  { key: "ohmybox", label: "Oh My Box", emoji: "🎁", tone: "teal" },
  { key: "bohemia", label: "Bohemia", emoji: "✨", tone: "rose" },
] as const;
export type FileSection = (typeof FILE_SECTIONS)[number]["key"];

export const FILE_CATS = [
  { key: "catalogue", label: "Catalogues", emoji: "📘" },
  { key: "prix", label: "Fiches de prix", emoji: "💰" },
  { key: "gabarit", label: "Gabarits", emoji: "📐" },
  { key: "contrat", label: "Modèles de contrat", emoji: "✍️" },
  { key: "autre", label: "Autres", emoji: "📁" },
] as const;
export type FileCat = (typeof FILE_CATS)[number]["key"];

export interface SharedFile {
  id: string; section: FileSection; category: FileCat; title: string; path: string; mime: string | null;
  size_bytes: number | null; restricted: boolean; created_by: string | null; created_at: string;
}
export const SHARED_BUCKET = "shared-files";

export function fileSize(b: number | null) {
  if (!b) return "";
  return b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(b / 1024))} Ko`;
}
