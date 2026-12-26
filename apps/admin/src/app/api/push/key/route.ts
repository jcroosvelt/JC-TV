import { NextResponse } from "next/server";
import { currentChurchId, handle } from "@/lib/http";
import { vapidFor } from "@/lib/vapid-store";

// Public : la clé publique VAPID est faite pour être lue par le navigateur (elle ne permet pas d'envoyer). Sans clés, l'application web masque l'option.
export const GET = handle(async () => {
  const v = await vapidFor(await currentChurchId());
  return NextResponse.json(v ? { enabled: true, publicKey: v.publicKey } : { enabled: false }, { headers: { "Cache-Control": "public, max-age=300" } });
});
