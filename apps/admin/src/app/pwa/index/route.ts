import { NextResponse } from "next/server";
import { publicConfig } from "@/lib/settings";
import { currentChurchId, handle } from "@/lib/http";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Page d'entrée de l'application web : le même programme sert toutes les églises ; seuls le nom (titre, nom sous l'icône de l'écran d'accueil)
 * et la couleur viennent de la configuration de l'église.
 */
export const GET = handle(async (req) => {
  const c = await publicConfig(await currentChurchId());
  const shell = await fetch(new URL("/app/app-shell.html", req.url), { cache: "no-store" });
  if (!shell.ok) return new NextResponse("Application web non installée sur ce serveur.", { status: 404 });
  const html = (await shell.text()).replaceAll("__CHURCH_NAME__", esc(String(c.name))).replaceAll("__CHURCH_SHORT__", esc(String(c.shortName || c.name))).replaceAll("__THEME_COLOR__", esc(String(c.theme.primary)));
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
});
