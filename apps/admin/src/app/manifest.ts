import type { MetadataRoute } from "next";
/** Application web installable (« Ajouter à l'écran d'accueil ») : le tableau de bord s'ouvre en plein écran, comme une application. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "JC-TV — Administration", short_name: "JC-TV Admin", lang: "fr", start_url: "/dashboard", scope: "/", display: "standalone",
    background_color: "#f4f5fb", theme_color: "#4f46e5",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
}
