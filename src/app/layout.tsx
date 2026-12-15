import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { getLang } from "@/lib/lang";
import { dir } from "@/lib/i18n";

// Polices servies par le site, préchargées, avec une police de secours aux mêmes dimensions : la page ne « saute » pas au chargement.
const sans = localFont({ src: "./fonts/dm-sans-latin-wght-normal.woff2", weight: "100 1000", variable: "--font-sans", display: "swap", adjustFontFallback: "Arial" });
// Arabe : Noto Sans Arabic (lettres arabes seulement ; les chiffres restent ceux de DM Sans, plus lisibles pour les montants)
const arabic = localFont({ src: "./fonts/noto-sans-arabic-arabic-wght-normal.woff2", weight: "100 900", variable: "--font-arabic", display: "swap", preload: false });
const display = localFont({ src: "./fonts/fraunces-latin-wght-normal.woff2", weight: "100 900", variable: "--font-display", display: "swap", adjustFontFallback: "Times New Roman" });

export const metadata: Metadata = {
  title: { default: "BOHEMIA OS", template: "%s · BOHEMIA OS" },
  description: "Plateforme de gestion interne de Bohemia Events",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Bohemia", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#2C2825" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={dir(lang)} className={`${sans.variable} ${arabic.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
