import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { vapidFromEnv } from "@/lib/web-push";

// Public : la clé publique VAPID est faite pour être lue par le navigateur (elle ne permet pas d'envoyer). Sans clés, l'application web masque l'option.
export const GET = handle(async () => {
  const v = vapidFromEnv();
  return NextResponse.json(v ? { enabled: true, publicKey: v.publicKey } : { enabled: false }, { headers: { "Cache-Control": "public, max-age=300" } });
});
