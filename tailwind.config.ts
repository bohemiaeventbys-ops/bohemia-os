import type { Config } from "tailwindcss";

// Design system BOHEMIA OS — fond beige chaud, fiches ivoire, texte charbon, actions vert olive.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Palette Bohemia (28 nov) : Forest, Spring, Blueberry, Rose, Sage, Lavande sur fond clair (jamais de jaune).
        ivory: { DEFAULT: "#F3EEF0", 50: "#FBF8F9" },
        paper: { DEFAULT: "#FFFFFF" },
        butter: { DEFAULT: "#FDF0F5" },
        sand: { 50: "#F7F3F4", 100: "#EFE9EA", 200: "#E3DBDC", 300: "#D2C8C9" },
        nude: { 100: "#F5E6E1", 200: "#ECCFC7", 300: "#E0B0A6" },
        taupe: { 300: "#B8B3A6", 400: "#9C978A", 500: "#7F7B70", 600: "#646156", 700: "#4D4B43" },
        ink: { DEFAULT: "#1E2823", 600: "#343F39", 500: "#4A544E", 400: "#5E6862", 300: "#8D948F" },
        line: { DEFAULT: "#DCD3CF", strong: "#C7BCB7" },
        // Forest : actions principales
        olive: { 50: "#EEF2EC", 100: "#DCE5D8", 200: "#BCCBB6", 500: "#4F6B55", 600: "#3B5442", 700: "#2E4434", 800: "#223428" },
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
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
      },
      boxShadow: {
        card: "0 1px 2px rgba(43, 41, 38, 0.04), 0 1px 1px rgba(43, 41, 38, 0.02)",
        pop: "0 12px 32px -8px rgba(43, 41, 38, 0.18), 0 2px 6px rgba(43, 41, 38, 0.06)",
      },
    },
  },
  plugins: [],
};
export default config;
