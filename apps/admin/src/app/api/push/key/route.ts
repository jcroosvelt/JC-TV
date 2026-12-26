import { NextResponse } from "next/server";
import { currentChurchId, handle } from "@/lib/http";
import { vapidFor } from "@/lib/vapid-store";
import { fcmFromEnv } from "@/lib/push";

// Public : la clé publique VAPID est faite pour être lue par le navigateur (elle ne permet pas d'envoyer). Sans clés, l'application web masque l'option.
export const GET = handle(async () => {
  const v = await vapidFor(await currentChurchId());
  const android = fcmFromEnv() !== null;   // le serveur sait-il envoyer à l'application Android ?
  return NextResponse.json(v ? { enabled: true, publicKey: v.publicKey, android } : { enabled: false, android }, { headers: { "Cache-Control": "public, max-age=300" } });
});
