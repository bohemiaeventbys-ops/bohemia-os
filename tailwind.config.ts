import type { Config } from "tailwindcss";
// Design system BOHEMIA OS (15 déc) : tout part de src/lib/design-tokens.ts.
// Fond blanc cassé, surfaces blanches, texte et menu charbon, action principale terracotta, laiton pour les détails de marque.
import { BRAND } from "./src/lib/design-tokens";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ivory: { DEFAULT: BRAND.background, 50: "#FBFAF7" },
        paper: { DEFAULT: BRAND.surface },
        butter: { DEFAULT: "#F6EFE1" },
        sand: { 50: "#FAF8F4", 100: "#F1EDE6", 200: BRAND.border, 300: "#D3CBC0" },
        nude: { 100: "#F5E6E1", 200: "#ECCFC7", 300: "#E0B0A6" },
        taupe: { 300: "#C9C0B5", 400: "#9C9389", 500: "#7A7168", 600: "#635B53", 700: "#4D4640" },
        // Texte : 300 reste lisible (contraste ≥ 4,5 sur le fond)
        ink: { DEFAULT: BRAND.charcoal, 600: "#3A3532", 500: "#57504A", 400: "#6B635C", 300: "#776F67", 200: "#B5ADA4" },
        line: { DEFAULT: BRAND.border, strong: "#D3CBC0" },
        charcoal: { DEFAULT: BRAND.charcoal, 700: "#3A3532", 800: "#332E2B", 900: "#1F1C1A" },
        // Terracotta : action principale (texte blanc, contraste 5,6)
        brand: { 50: "#FBF1EE", 100: "#F5DED6", 200: "#EBBFB1", 500: "#C0654A", 600: BRAND.primary, DEFAULT: BRAND.primary, 700: BRAND.primaryHover, 800: "#743524" },
        // Laiton : détails de marque seulement (jamais pour du texte sur fond clair)
        brass: { 50: "#FAF5EA", 100: "#F2E8D3", 200: "#E6D4AE", DEFAULT: BRAND.brass, 700: "#7A6230" },
        // Ancien « olive » : repris par le terracotta, pour que les anciens écrans suivent sans tout réécrire
        olive: { 50: "#FBF1EE", 100: "#F5DED6", 200: "#EBBFB1", 500: "#C0654A", 600: "#B45A40", 700: BRAND.primary, 800: BRAND.primaryHover },
        // Spring : validé, bon état
        sage: { 50: "#EFF8EE", 100: "#DDF0DA", 200: "#BCE2B6", 400: "#7CC271", 500: "#55A84A", 600: "#43903A", 700: "#357330", 800: "#2A5B26" },
        // Rouge : avertissements, manques, erreurs
        clay: { 50: "#FEF0EE", 100: "#FCDCD7", 200: "#F7B6AD", 500: "#E0483A", 600: "#C4392C", 700: "#9C2C22" },
        // Lavande : en attente, à renseigner (jamais de jaune)
        ochre: { 50: "#F5F0FC", 100: "#EAE0F8", 200: "#D6C4F1", 300: "#BEA5E8", 400: "#A587DD", 500: "#8C69D1", 600: "#7452B8", 700: "#5A3E93" },
        // Blueberry : informations, réservé, horaires
        mist: { 50: "#EEF4FD", 100: "#DBE8FB", 200: "#BCD4F6", 500: "#4F86D9", 600: "#3B6FC0", 700: "#2E5799" },
        // Rose : design, événements
        rose: { 50: "#FDF1F5", 100: "#FBE0E9", 200: "#F6C2D3", 300: "#EFA0B9", 500: "#E0628B", 600: "#C94C75", 700: "#A33A5E" },
        plum: { 50: "#F1F2FD", 100: "#E1E3FA", 200: "#C3C7F4", 500: "#6670DD", 600: "#5058C4", 700: "#3F459C" },
        teal: { 50: "#E8F7F6", 100: "#CDEFEC", 200: "#9EDDD7", 500: "#1E9E94", 600: "#17857C", 700: "#136B64" },
      },
      keyframes: { loadbar: { "0%": { transform: "translateX(-100%)" }, "100%": { transform: "translateX(300%)" } } },
      fontFamily: {
        sans: ["var(--font-sans)", "var(--font-arabic)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
      spacing: { tap: "2.75rem" /* 44 px : zone tactile minimale */ },
      minHeight: { tap: "2.75rem" },
      minWidth: { tap: "2.75rem" },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
      },
      boxShadow: {
        card: "0 1px 2px rgba(44, 40, 37, 0.05), 0 1px 1px rgba(44, 40, 37, 0.03)",
        pop: "0 12px 32px -8px rgba(43, 41, 38, 0.18), 0 2px 6px rgba(43, 41, 38, 0.06)",
      },
    },
  },
  plugins: [],
};
export default config;
