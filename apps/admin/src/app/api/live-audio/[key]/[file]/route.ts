import { currentChurchId, throttleIp } from "@/lib/http";
import { playlistFor, segmentFor } from "@/lib/live-audio";

type Ctx = { params: Promise<{ key: string; file: string }> };
/**
 * Flux audio public (lu par l'app et tout lecteur HLS) : index.m3u8 et N.mp3. La clé secrète est dans l'adresse.
 * Les segments sont immuables (cache long côté réseau de diffusion) ; la liste de lecture est rafraîchie toutes les 2 s.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { key, file } = await ctx.params;
  // Limite large : des fidèles derrière une même adresse (réseau mobile) ne doivent pas se bloquer entre eux.
  try { throttleIp(req, "live-audio", 1200, 60_000); } catch { return new Response("Trop de requêtes", { status: 429 }); }
  const churchId = await currentChurchId();
  if (file === "index.m3u8") {
    const p = await playlistFor(churchId, key);
    if (!p) return new Response("Pas encore de son.", { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(p.text, { headers: { "content-type": "application/vnd.apple.mpegurl", "cache-control": p.ended ? "public, max-age=30" : "public, max-age=0, s-maxage=2, stale-while-revalidate=2", "x-content-type-options": "nosniff" } });
  }
  const m = /^(\d{1,12})\.mp3$/.exec(file);
  if (!m) return new Response("Introuvable", { status: 404 });
  const seg = await segmentFor(churchId, key, Number(m[1]));
  if (!seg) return new Response("Introuvable", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(seg), { headers: { "content-type": "audio/mpeg", "cache-control": "public, max-age=3600, s-maxage=3600, immutable", "x-content-type-options": "nosniff" } });
}
