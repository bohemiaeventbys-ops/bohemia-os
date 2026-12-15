import type { Lang } from "./i18n";

/** Texte en deux langues, écrit sur place : L(lang)("Français", "العربية"). Les montants et chiffres restent en chiffres latins. */
export const L = (lang: Lang) => (fr: string, ar: string) => (lang === "ar" ? ar : fr);
