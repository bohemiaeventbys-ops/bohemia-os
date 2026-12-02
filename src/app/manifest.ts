import type { MetadataRoute } from "next";

/** L'appli sur l'écran d'accueil du téléphone : nom, icône, couleurs. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bohemia OS",
    short_name: "Bohemia",
    start_url: "/semaine",
    display: "standalone",
    background_color: "#F6F1EA",
    theme_color: "#2E4434",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
