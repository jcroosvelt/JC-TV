import { withChurch } from "./db";
import { youtubeId } from "./youtube";

/**
 * Fin automatique des directs YouTube. Le serveur regarde de temps en temps (au plus une fois par minute et par direct, quand quelqu'un ouvre la liste
 * des médias, et à la tâche quotidienne) si la page de la vidéo indique que le direct est terminé ; il ne le ferme qu'après TROIS constats de fin
 * d'affilée (une page illisible, un refus de YouTube ou un réseau coupé ne ferment jamais un direct). L'application, elle, coupe tout de suite quand le
 * lecteur YouTube annonce la fin. Écrit d'après le format actuel de la page YouTube ; NON VÉRIFIÉ contre un vrai direct (voir PROJECT_STATUS.md).
 */
export const LIVE_CHECK_INTERVAL_SECONDS = 60;
export const LIVE_END_CONFIRMATIONS = 3;

export type LiveVerdict = "live" | "ended" | "unknown";
/** « isLiveNow:true » = en cours ; « isLiveNow:false » avec une heure de fin (endTimestamp) = terminé ; tout le reste (à venir, page inattendue) = inconnu. */
export function classifyYoutubePage(html: string): LiveVerdict {
  if (/"isLiveNow"\s*:\s*true/.test(html)) return "live";
  if (/"isLiveNow"\s*:\s*false/.test(html) && /"endTimestamp"\s*:\s*"/.test(html)) return "ended";
  return "unknown";
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
let override: Fetcher | undefined;
export function setYoutubeFetch(f: Fetcher | undefined) { override = f; }

async function verdictFor(id: string): Promise<LiveVerdict> {
  try {
    const f: Fetcher = override ?? ((u, i) => fetch(u, i));
    const res = await f(`https://www.youtube.com/watch?v=${id}`, {
      headers: { "accept-language": "en-US,en;q=0.9", "user-agent": "Mozilla/5.0 (compatible; church-app/1.0)", cookie: "CONSENT=YES+1; SOCS=CAI" },
      signal: AbortSignal.timeout(4000), redirect: "follow",
    });
    if (!res.ok) return "unknown";
    return classifyYoutubePage((await res.text()).slice(0, 3_000_000));
  } catch { return "unknown"; }
}

/** Vérifie les directs YouTube « en cours » de l'église (trois au plus à la fois). Renvoie le nombre de directs terminés par cet appel. */
export async function refreshYoutubeLives(churchId: string): Promise<number> {
  if (process.env.NODE_ENV === "test" && !override) return 0;
  const due = await withChurch(churchId, async (tx) => (await tx.query(
    `UPDATE media_items SET live_checked_at = now()
      WHERE id IN (SELECT id FROM media_items WHERE kind = 'live' AND live_status = 'live' AND playback_url LIKE 'https://www.youtube.com/watch?v=%'
                      AND (live_checked_at IS NULL OR live_checked_at < now() - make_interval(secs => $1)) ORDER BY live_checked_at NULLS FIRST LIMIT 3 FOR UPDATE SKIP LOCKED)
      RETURNING id, playback_url`, [LIVE_CHECK_INTERVAL_SECONDS])).rows);
  let ended = 0;
  // Pages lues en parallèle : la liste des médias n'attend au pire qu'un seul délai (4 s), pas trois.
  const verdicts = await Promise.all(due.map(async (d) => { const vid = youtubeId(d.playback_url as string); return vid ? verdictFor(vid) : ("unknown" as const); }));
  for (const [i, d] of due.entries()) {
    const v = verdicts[i]!;
    await withChurch(churchId, async (tx) => {
      if (v === "live") await tx.query("UPDATE media_items SET live_end_checks = 0 WHERE id = $1", [d.id]);
      else if (v === "ended") {
        const r = (await tx.query(
          `UPDATE media_items SET live_end_checks = live_end_checks + 1,
                 live_status = CASE WHEN live_end_checks + 1 >= $2 THEN 'ended' ELSE live_status END, updated_at = now()
            WHERE id = $1 AND live_status = 'live' RETURNING live_status`, [d.id, LIVE_END_CONFIRMATIONS])).rows[0];
        if (r?.live_status === "ended") {
          ended++;
          await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,NULL,'media.live_ended_auto','media',$2)", [churchId, d.id]);
        }
      }
    });
  }
  return ended;
}
