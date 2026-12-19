import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { syncAelfReadings } from "@/lib/aelf";
import { rateLimit } from "@/lib/rate-limit";
import { AuthError } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

/** Lance tout de suite la synchronisation AELF (aujourd'hui + 30 jours) au lieu d'attendre la tâche quotidienne. */
export const maxDuration = 60;
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { churchId, s } = await session(req);
  const actor = requirePermission(s, "content.write");
  if (!rateLimit(`aelf-sync:${churchId}`, 6, 60_000).ok) throw new AuthError(429, "Trop de demandes. Réessayez dans une minute.");
  const refresh = ((await req.json().catch(() => ({}))) as { refresh?: boolean }).refresh === true;
  return NextResponse.json(await syncAelfReadings(actor.churchId, undefined, { refresh }));
});
