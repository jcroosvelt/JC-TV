import { withChurch } from "./db";

/**
 * Synchronisation des lectures du jour depuis l'API publique de l'AELF (lectionnaire liturgique francophone).
 * ACTIVÉE par défaut sur décision du propriétaire (AELF_SYNC=0 pour la couper) : les textes sont © AELF ; l'accord de réutilisation
 * de l'AELF reste à obtenir par l'Église (voir docs/LECTIONNAIRE.md). Jamais d'écrasement d'une lecture saisie à la main.
 */
const ZONES = ["romain", "france", "afrique", "belgique", "canada", "luxembourg", "suisse"] as const;
const SOURCE = "AELF — Association Épiscopale Liturgique pour les pays Francophones (aelf.org)";
const TRANSLATION = "Lectionnaire AELF";
const DAYS_AHEAD = 30;
const CONCURRENCY = 6;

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
type Infos = { date?: string; couleur?: string | null; annee?: string | null; semaine?: string | null; jour_liturgique_nom?: string | null; fete?: string | null; degre?: string | null; ligne2?: string | null; ligne3?: string | null };

export type Section = { kind: "first" | "psalm" | "second" | "gospel"; label: string; reference: string; title: string; intro: string; refrain: string; acclamation: string; text: string };
export type Context = { line: string; title: string; color: string; year: string; weekday: string };
const LABEL = { first: "Première lecture", psalm: "Psaume", second: "Deuxième lecture", gospel: "Évangile" } as const;
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** Année liturgique du dimanche (A, B ou C) : change au 1er dimanche de l'Avent (dimanche le plus proche du 30 novembre). */
export function sundayCycle(day: string): "A" | "B" | "C" {
  const d = new Date(day + "T00:00:00Z"), y = d.getUTCFullYear();
  const adv = new Date(Date.UTC(y, 10, 27)); adv.setUTCDate(27 + ((7 - adv.getUTCDay()) % 7));   // 1er dimanche de l'Avent de l'année civile y
  const start = d >= adv ? y : y - 1;
  return (["A", "B", "C"] as const)[(((start - 2022) % 3) + 3) % 3]!;
}
const ordinal = (s: string) => s.replace(/\b1(?:ère|er|re)\b/i, "1re").replace(/\b(\d+)(?:ème|e)\b/i, "$1e");
const clean = (v: unknown) => (typeof v === "string" ? htmlToText(v) : "");

/** Contexte liturgique du jour, ex. « lundi, 2e semaine du Temps ordinaire, Année B, vert ». */
export function buildContext(info: Infos, day: string): Context {
  const weekday = JOURS[new Date(day + "T00:00:00Z").getUTCDay()]!;
  const week = clean(info.semaine).replace(/\bTemps Ordinaire\b/, "Temps ordinaire");
  const weekNorm = week ? ordinal(week).replace(/^(\d+\S*) Semaine/, "$1 semaine") : "";
  const year = /^[ABC]$/.test(info.annee ?? "") ? (info.annee as string) : sundayCycle(day);
  const color = clean(info.couleur).toLowerCase();
  const degre = clean(info.degre), ligne2 = clean(info.ligne2), ligne3 = clean(info.ligne3), fete = clean(info.fete), nom = clean(info.jour_liturgique_nom);
  const isFerie = (x: string) => !x || /^de la férie$/i.test(x);
  const isDate = (x: string) => /^\d{1,2}(er)? \p{L}+$/u.test(x);
  let title = !isFerie(nom) && !isDate(nom) ? nom : !isFerie(fete) && !/^(Fête|Solennité|Mémoire)/i.test(fete) ? fete : "";
  title = ordinal(title.replace(/\s*\(semaine [IVX]+ du Psautier\)/i, "")).replace(/^(\d+e|1re) Dimanche/, "$1 dimanche");
  const rank = ligne3 || (/^(Solennité|Fête|Mémoire)/i.test(ligne2) ? ligne2 : "");
  if (title && rank && !title.includes(rank)) title += ` (${rank})`;
  const parts = [weekNorm ? `${weekday}, ${weekNorm}` : degre ? `${weekday}, ${degre.replace(/^F(é|e)rie/i, "férie")}` : weekday, `Année ${year}`];
  if (color) parts.push(color);
  return { line: parts.join(", "), title, color, year, weekday };
}

/** Transforme la réponse de l'API en lecture du jour structurée, ou null si la forme est inattendue (on n'invente rien).
 *  Jours de semaine : 1re lecture, psaume, évangile. Dimanches et fêtes : on ajoute la 2e lecture. */
export function parseMesse(json: unknown, dayHint?: string): { reference: string; body: string; sections: Section[]; context: Context } | null {
  const root = json as { informations?: Infos; messes?: { nom?: string; lectures?: Lecture[] }[] } | null;
  const messes = Array.isArray(root?.messes) ? root!.messes : [];
  const messe = messes.find((m) => /messe du jour/i.test(m?.nom ?? "")) ?? messes[0];
  const lectures = messe?.lectures;
  if (!Array.isArray(lectures) || lectures.length === 0) return null;
  const info = root?.informations ?? {};
  const day = dayHint ?? info.date ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ctx = buildContext(info, day);
  const feast = ctx.weekday === "dimanche" || /solennit|fête/i.test([info.degre, info.fete, info.ligne2, info.ligne3].join(" "));
  const first = (...types: string[]) => lectures.find((l) => l && l.type && types.includes(l.type) && typeof l.contenu === "string" && l.contenu.trim());
  const picks: [Section["kind"], Lecture | undefined][] = [["first", first("lecture_1")], ["psalm", first("psaume", "cantique")], ["second", feast ? first("lecture_2") : undefined], ["gospel", first("evangile")]];
  const sections: Section[] = [];
  for (const [kind, l] of picks) {
    if (!l) continue;
    sections.push({ kind, label: LABEL[kind], reference: clean(l.ref), title: clean(l.titre), intro: clean(l.intro_lue), refrain: clean(l.refrain_psalmique), acclamation: clean(l.verset_evangile), text: htmlToText(l.contenu!) });
  }
  if (!sections.length) return null;
  const body = sections.map((x) => [`${x.label}${x.reference ? ` — ${x.reference}` : ""}`, x.title, x.intro, x.refrain && `Refrain : ${x.refrain}`, x.acclamation && `Acclamation : ${x.acclamation}`, x.text].filter(Boolean).join("\n")).join("\n\n———\n\n");
  if (body.length > 20000) return null;
  return { reference: sections.map((x) => x.reference).filter(Boolean).join(" ; ").slice(0, 200) || "Lectures du jour", body, sections, context: ctx };
}

export function aelfEnabled() { return process.env.AELF_SYNC !== "0"; }
function zone() { const z = process.env.AELF_ZONE ?? "romain"; return (ZONES as readonly string[]).includes(z) ? z : "romain"; }

/** Importe aujourd'hui et les 30 jours suivants. Ne touche jamais une lecture saisie à la main ; ne remplace une lecture AELF que si elle est à l'ancien format
 *  ou si `refresh` est demandé. Échec réseau = on réessaie au prochain passage. */
export async function syncAelfReadings(churchId: string, fetcher: FetchLike = fetch as unknown as FetchLike, opts: { refresh?: boolean } = {}) {
  if (!aelfEnabled()) return { enabled: false, imported: 0, skipped: 0, failed: 0 };
  const out = { enabled: true, imported: 0, skipped: 0, failed: 0 };
  const days: string[] = await withChurch(churchId, async (tx) =>
    (await tx.query("SELECT to_char((now() AT TIME ZONE c.timezone)::date + g, 'YYYY-MM-DD') AS d FROM churches c, generate_series(0, $1) g ORDER BY g", [DAYS_AHEAD])).rows.map((r) => r.d));
  const one = async (day: string) => {
    const cur = await withChurch(churchId, async (tx) => (await tx.query("SELECT source, sections IS NULL AS legacy FROM daily_readings WHERE reading_date = $1", [day])).rows[0]);
    if (cur && !(cur.source === SOURCE && (cur.legacy || opts.refresh))) { out.skipped++; return; }
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 8000);
      let res; try { res = await fetcher(`https://api.aelf.org/v1/messes/${day}/${zone()}`, { signal: ctl.signal }); } finally { clearTimeout(timer); }
      if (!res.ok) { out.failed++; return; }
      const parsed = parseMesse(await res.json(), day);
      if (!parsed) { out.failed++; return; }
      const n = await withChurch(churchId, async (tx) => (await tx.query(
        `INSERT INTO daily_readings(church_id,reading_date,reference,translation,source,body,sections,context,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'published')
         ON CONFLICT (church_id, reading_date) DO UPDATE SET reference=EXCLUDED.reference, translation=EXCLUDED.translation, body=EXCLUDED.body,
           sections=EXCLUDED.sections, context=EXCLUDED.context, updated_at=now() WHERE daily_readings.source = $5`,
        [churchId, day, parsed.reference, TRANSLATION, SOURCE, parsed.body, JSON.stringify(parsed.sections), JSON.stringify(parsed.context)])).rowCount);
      if (n) out.imported++; else out.skipped++;
    } catch { out.failed++; }
  };
  for (let i = 0; i < days.length; i += CONCURRENCY) await Promise.all(days.slice(i, i + CONCURRENCY).map(one));
  return out;
}
