import { refreshYoutubeLives } from "./youtube-live";
import { purgeEndedAudio } from "./live-audio";
import { withChurch } from "./db";
import { timingSafeEqual } from "node:crypto";
import { AuthError } from "./auth";
import { purgeExpiredRequests } from "./requests";
import { purgeChat } from "./chat";
import { purgeDeliveries, runDueCampaigns } from "./notifications";
import { expirePendingOnline } from "./online-payments";
import { syncAelfReadings } from "./aelf";
import { remindTomorrowEvents } from "./auto-notify";
import { getVideoProvider } from "./live-inputs";

/** Authentifie l'appel planifié : `Authorization: Bearer <CRON_SECRET>` (Vercel Cron l'envoie lui-même quand CRON_SECRET est défini). */
export function assertCronAuth(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) throw new AuthError(503, "Tâches planifiées non configurées (CRON_SECRET).");
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new AuthError(401, "Non autorisé.");
}

/** Durée de conservation des enregistrements de directs chez le fournisseur vidéo (annoncée dans la confidentialité). */
const RECORDING_DAYS = 30;

/** Tâches périodiques de l'église : envoi des campagnes programmées + rétention des données. Idempotent. */
export async function runJobs(churchId: string) {
  return {
    campaigns: await runDueCampaigns(churchId),
    eventReminders: await remindTomorrowEvents(churchId),
    requestsPurged: await purgeExpiredRequests(churchId),
    chatMessagesPurged: await purgeChat(churchId),
    deliveriesPurged: await purgeDeliveries(churchId),
    onlinePaymentsExpired: await expirePendingOnline(churchId),
    aelfReadings: await syncAelfReadings(churchId),
    youtubeLivesEnded: await refreshYoutubeLives(churchId).catch(() => 0),
    videoRecordingsPurged: await getVideoProvider().purgeRecordings(new Date(Date.now() - RECORDING_DAYS * 86400_000)).catch(() => 0),
    liveAudioPurged: await withChurch(churchId, (tx) => purgeEndedAudio(tx)),
  };
}
