import { NextResponse } from "next/server";
import { publicConfig } from "@/lib/settings";
import { currentChurchId, handle } from "@/lib/http";

// Public : lu par l'application au démarrage (thème, modules, langues, contact). Aucune donnée privée.
export const GET = handle(async () => {
  const cfg = await publicConfig(await currentChurchId());
  return NextResponse.json(cfg, { headers: { "Cache-Control": "public, max-age=60" } });
});
