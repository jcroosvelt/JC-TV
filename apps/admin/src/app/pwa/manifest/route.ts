import { NextResponse } from "next/server";
import { publicConfig } from "@/lib/settings";
import { currentChurchId, handle } from "@/lib/http";

/** Manifeste de l'application web (PWA) de l'église : nom, couleurs et icônes propres à cette église. */
export const GET = handle(async () => {
  const c = await publicConfig(await currentChurchId());
  const name = String(c.name), short = String(c.shortName || c.name);
  const body = {
    name, short_name: short, lang: "fr", start_url: "/app", scope: "/app", id: "/app", display: "standalone", orientation: "portrait",
    background_color: "#ffffff", theme_color: String(c.theme.primary),
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
  return new NextResponse(JSON.stringify(body), { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=300" } });
});
