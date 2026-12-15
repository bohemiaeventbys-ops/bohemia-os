/**
 * Identité visuelle BOHEMIA OS : la seule source des couleurs, tailles et états.
 * Tailwind (tailwind.config.ts), les boutons (components/ui/button.tsx), les statuts (components/ui/badge.tsx)
 * et les styles communs (app/globals.css) lisent ces valeurs. Un nouvel écran n'invente pas de couleur :
 * il utilise bg-ivory / bg-paper / text-ink / border-line / bg-brand / brass, et buttonClass() pour les actions.
 *
 * Contrastes vérifiés (WCAG AA ≥ 4,5) : blanc sur terracotta 5,6 · charbon sur fond 13,4 · texte clair sur menu 13,4
 * · laiton sur menu 6,5 (le laiton sur blanc ne fait que 2,2 : jamais pour du texte sur fond clair).
 */
export const BRAND = {
  background: "#F7F5F1", // blanc cassé : fond des pages
  surface: "#FFFFFF", // fiches, cartes, tableaux
  charcoal: "#2C2825", // texte et menu latéral
  border: "#E6E0D8", // bordures et séparateurs
  primary: "#A64E36", // terracotta foncé : UNE action principale par écran, texte blanc
  primaryHover: "#8E412D",
  brass: "#C8A96E", // laiton : logo, filets, pastille de la rubrique ouverte
} as const;

/** Tailles d'action : 44 px minimum pour tout ce qui se touche du doigt. */
export const TAP_MIN_PX = 44;
