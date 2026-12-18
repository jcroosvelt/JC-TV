import { withChurch } from "./db";

/**
 * Synchronisation des lectures du jour depuis l'API publique de l'AELF (lectionnaire liturgique francophone).
 * ACTIVÉE par défaut sur décision du propriétaire (AELF_SYNC=0 pour la couper) : les textes sont © AELF ; l'accord de réutilisation
 * de l'AELF reste à obtenir par l'Église (voir docs/LECTIONNAIRE.md). Jamais d'écrasement d'une lecture saisie à la main.
 */
const ZONES = ["romain", "france", "afrique", "belgique", "canada", "luxembourg", "suisse"] as const;
const SOURCE = "AELF — Association Épiscopale Liturgique pour les pays Francophones (aelf.org)";
const TRANSLATION = "Lectionnaire AELF";
const DAYS_AHEAD = 3;

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", laquo: "«", raquo: "»", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—", hellip: "…" };
export function htmlToText(h: string): string {
  return h
    .replace(/<br\s*\/?>\s*\n?/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t\u00a0]+\n/g, "\n").replace(/\n[ \t\u00a0]{2,}/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

type Lecture = { type?: string; titre?: string | null; contenu?: string | null; ref?: string | null; intro_lue?: string | null; refrain_psalmique?: string | null; ref_refrain?: string | null; verset_evangile?: string | null };
const HEAD: Record<string, string> = { lecture_1: "Première lecture", psaume: "Psaume", cantique: "Cantique", lecture_2: "Deuxième lecture", evangile: "Évangile" };

/** Transforme la réponse de l'API en lecture du jour, ou null si la forme est inattendue (on n'invente rien). */
export function parseMesse(json: unknown): { reference: string; body: string } | null {
  const messes = (json as { messes?: { lectures?: Lecture[] }[] } | null)?.messes;
  const lectures = Array.isArray(messes) ? messes[0]?.lectures : undefined;
  if (!Array.isArray(lectures) || lectures.length === 0) return null;
  const parts: string[] = [], refs: string[] = [];
  for (const l of lectures) {
    if (!l || typeof l.contenu !== "string" || !l.contenu.trim() || !l.type) continue;
    const head = HEAD[l.type] ?? l.type.replace(/_/g, " ");
    const ref = l.ref ? htmlToText(String(l.ref)) : "";
    if (ref) refs.push(ref);
    const lines = [`${head}${ref ? ` — ${ref}` : ""}`];
    if (l.titre) lines.push(htmlToText(l.titre));
    if (l.intro_lue) lines.push(htmlToText(l.intro_lue));
    if (l.refrain_psalmique) lines.push(`Refrain : ${htmlToText(l.refrain_psalmique)}`);
    if (l.verset_evangile) lines.push(`Acclamation : ${htmlToText(l.verset_evangile)}`);
    lines.push(htmlToText(l.contenu));
    parts.push(lines.filter(Boolean).join("\n"));
  }
  if (!parts.length) return null;
  const body = parts.join("\n\n———\n\n");
  if (body.length > 20000) return null;
  return { reference: refs.join(" ; ").slice(0, 200) || "Lectures du jour", body };
}

export function aelfEnabled() { return process.env.AELF_SYNC !== "0"; }
function zone() { const z = process.env.AELF_ZONE ?? "afrique"; return (ZONES as readonly string[]).includes(z) ? z : "afrique"; }

/** Importe aujourd'hui et les jours suivants. N'écrase jamais une lecture existante. Échec réseau = on réessaie au prochain passage. */
export async function syncAelfReadings(churchId: string, fetcher: FetchLike = fetch as unknown as FetchLike) {
  if (!aelfEnabled()) return { enabled: false, imported: 0, skipped: 0, failed: 0 };
  const out = { enabled: true, imported: 0, skipped: 0, failed: 0 };
  const days: string[] = await withChurch(churchId, async (tx) =>
    (await tx.query("SELECT to_char((now() AT TIME ZONE c.timezone)::date + g, 'YYYY-MM-DD') AS d FROM churches c, generate_series(0, $1) g ORDER BY g", [DAYS_AHEAD])).rows.map((r) => r.d));
  for (const day of days) {
    const exists = await withChurch(churchId, async (tx) => (await tx.query("SELECT 1 FROM daily_readings WHERE reading_date = $1", [day])).rowCount);
    if (exists) { out.skipped++; continue; }
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 8000);
      let res; try { res = await fetcher(`https://api.aelf.org/v1/messes/${day}/${zone()}`, { signal: ctl.signal }); } finally { clearTimeout(timer); }
      if (!res.ok) { out.failed++; continue; }
      const parsed = parseMesse(await res.json());
      if (!parsed) { out.failed++; continue; }
      const n = await withChurch(churchId, async (tx) => (await tx.query(
        `INSERT INTO daily_readings(church_id,reading_date,reference,translation,source,body,status) VALUES ($1,$2,$3,$4,$5,$6,'published') ON CONFLICT (church_id, reading_date) DO NOTHING`,
        [churchId, day, parsed.reference, TRANSLATION, SOURCE, parsed.body])).rowCount);
      if (n) out.imported++; else out.skipped++;
    } catch { out.failed++; }
  }
  return out;
}
