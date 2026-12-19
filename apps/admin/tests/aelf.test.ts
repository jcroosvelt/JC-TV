import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { getDaily, upsertReading } from "@/lib/daily";
import { htmlToText, parseMesse, sundayCycle, syncAelfReadings, type FetchLike } from "@/lib/aelf";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_aelf_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let editor: SessionInfo, member: SessionInfo, editorB: SessionInfo, memberToken = "";

const READING = { reference: "Jean 3, 16-18", translation: "Crampon 1923", source: "Domaine public", body: "Texte saisi à la main" };

async function mk(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
  const t = (await login(church, email, PW)).token;
  return { t, s: (await validateSession(church, t))! };
}

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('content.write','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const tz = slug === "eg-a" ? "Pacific/Kiritimati" : "Pacific/Pago_Pago";   // UTC+14 / UTC-11 : jours différents
    const id = (await owner.query("INSERT INTO churches(slug,name,timezone) VALUES ($1,$1,$2) RETURNING id", [slug, tz])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    for (const [code, perms] of [["editor", ["content.write"]], ["member", []]] as [string, string[]][]) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  editor = (await mk("ed@a.test", A, "editor")).s;
  const m = await mk("m@a.test", A, "member"); member = m.s; memberToken = m.t;
  editorB = (await mk("ed@b.test", B, "editor")).s;
  process.env.CHURCH_SLUG = "eg-a";
});
afterAll(async () => {
  await appPool.end(); await owner.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});


const SAMPLE = {"informations": {"date": "2027-01-18", "couleur": "vert", "annee": "Impaire", "semaine": "2ème Semaine du Temps Ordinaire", "degre": "", "fete": "de la férie", "jour_liturgique_nom": "de la férie", "ligne2": "de la férie", "ligne3": ""}, "messes": [{"nom": "Messe du jour", "lectures": [{"type": "lecture_1", "titre": "Un titre", "contenu": "<p>Voici venir des jours&nbsp;:<br />\nje susciterai.</p>", "ref": "Jr 23, 5-8", "intro_lue": "Lecture du livre du prophète Jérémie"}, {"type": "psaume", "contenu": "<p>Dieu, donne au roi tes pouvoirs.</p>", "ref": "Ps 71 (72)", "refrain_psalmique": "<p><strong>Refrain</strong></p>"}, {"type": "evangile", "contenu": "<p>Voici comment fut engendré Jésus Christ.</p>", "ref": "Mt 1, 18-24", "intro_lue": "Évangile de Jésus Christ selon saint Matthieu", "verset_evangile": "<p>Alléluia</p>"}]}]};
const ok = (body: unknown): FetchLike => async () => ({ ok: true, status: 200, json: async () => body });
const savedEnv = { ...process.env };
afterAll(() => { process.env = savedEnv; });

describe("lectures AELF", () => {
  it("convertit le HTML en texte lisible", () => {
    expect(htmlToText("<p>A&nbsp;: b<br />\nc</p><p>d &amp; e &#8217;</p>")).toBe("A : b\nc\n\nd & e ’");
  });
  it("assemble références et texte ; une réponse inattendue donne null (rien n'est inventé)", () => {
    const r = parseMesse(SAMPLE, "2027-01-18")!;
    expect(r.reference).toBe("Jr 23, 5-8 ; Ps 71 (72) ; Mt 1, 18-24");
    expect(r.body).toContain("Première lecture — Jr 23, 5-8");
    expect(r.body).toContain("Évangile — Mt 1, 18-24");
    expect(r.body).toContain("Acclamation : Alléluia");
    expect(r.body).not.toContain("<");
    expect(parseMesse({}, "2027-01-18")).toBeNull();
    expect(parseMesse({ messes: [{ lectures: [] }] }, "2027-01-18")).toBeNull();
    expect(parseMesse(null, "2027-01-18")).toBeNull();
  });
  it("contexte liturgique : jour, semaine, année et couleur ; année du dimanche calculée en semaine", () => {
    const r = parseMesse(SAMPLE, "2027-01-18")!;
    expect(r.context.line).toBe("lundi, 2e semaine du Temps ordinaire, Année B, vert");
    expect(sundayCycle("2026-12-20")).toBe("B"); expect(sundayCycle("2026-11-28")).toBe("A"); expect(sundayCycle("2026-11-29")).toBe("B");
    expect(sundayCycle("2027-11-28")).toBe("C"); expect(sundayCycle("2027-11-27")).toBe("B"); expect(sundayCycle("2027-11-29")).toBe("C");
  });
  it("semaine : 1re lecture, psaume, évangile (jamais la 2e) ; dimanche et fête : la 2e lecture s'ajoute", () => {
    const L = (type: string, ref: string) => ({ type, ref, contenu: `<p>${ref}</p>` });
    const messes = [{ nom: "Messe du jour", lectures: [L("lecture_1", "A 1"), L("lecture_1", "A bis"), L("psaume", "P 1"), L("lecture_2", "B 2"), L("evangile", "E 1"), L("evangile", "E court")] }];
    const week = parseMesse({ informations: { couleur: "vert", semaine: "3ème Semaine du Temps Ordinaire", degre: "" }, messes }, "2027-01-19")!;
    expect(week.sections.map((x) => x.kind)).toEqual(["first", "psalm", "gospel"]);
    expect(week.sections.map((x) => x.reference)).toEqual(["A 1", "P 1", "E 1"]);
    const sunday = parseMesse({ informations: { couleur: "vert", semaine: "2ème Semaine du Temps Ordinaire" }, messes }, "2027-01-17")!;
    expect(sunday.sections.map((x) => x.kind)).toEqual(["first", "psalm", "second", "gospel"]);
    const feast = parseMesse({ informations: { couleur: "blanc", degre: "Solennité du Seigneur", jour_liturgique_nom: "Nativité du Seigneur" }, messes }, "2026-12-25")!;
    expect(feast.sections.some((x) => x.kind === "second")).toBe(true);
    expect(feast.context.title).toContain("Nativité du Seigneur");
  });
  it("coupée avec AELF_SYNC=0 : aucun appel réseau, aucune écriture", async () => {
    process.env.AELF_SYNC = "0";
    let calls = 0;
    const r = await syncAelfReadings(A, async () => { calls++; throw new Error("ne doit pas être appelé"); });
    expect(r.enabled).toBe(false); expect(calls).toBe(0);
  });
  it("activée par défaut : importe 31 jours (aujourd'hui + 30) publiés, avec la source AELF, puis ne réimporte pas", async () => {
    delete process.env.AELF_SYNC;
    const urls: string[] = [];
    const f: FetchLike = async (u) => { urls.push(u); return ok(SAMPLE)(u); };
    const r = await syncAelfReadings(A, f);
    expect(r).toMatchObject({ enabled: true, imported: 31, failed: 0 });
    expect(urls[0]).toMatch(/^https:\/\/api\.aelf\.org\/v1\/messes\/\d{4}-\d{2}-\d{2}\/romain$/);
    const rows = (await owner.query("SELECT * FROM daily_readings WHERE church_id=$1", [A])).rows;
    expect(rows).toHaveLength(31);
    expect(rows[0].status).toBe("published"); expect(rows[0].source).toContain("AELF"); expect(rows[0].translation).toBe("Lectionnaire AELF");
    const again = await syncAelfReadings(A, f);
    expect(again).toMatchObject({ imported: 0, skipped: 31 });
  });
  it("n'écrase jamais une lecture saisie à la main ; erreurs réseau et réponses invalides comptées sans rien écrire", async () => {
    process.env.AELF_SYNC = "1";
    await owner.query("DELETE FROM daily_readings WHERE church_id=$1", [A]);
    const today = (await owner.query("SELECT to_char((now() AT TIME ZONE timezone)::date,'YYYY-MM-DD') d FROM churches WHERE id=$1", [A])).rows[0].d;
    await upsertReading(editor, today, { ...READING, status: "published" });
    const bad = await syncAelfReadings(A, async () => { throw new Error("réseau"); });
    expect(bad).toMatchObject({ imported: 0, failed: 30, skipped: 1 });
    const http500: FetchLike = async () => ({ ok: false, status: 500, json: async () => ({}) });
    expect((await syncAelfReadings(A, http500)).failed).toBe(30);
    expect((await syncAelfReadings(A, ok({ messes: [] }))).failed).toBe(30);
    expect((await owner.query("SELECT count(*)::int n FROM daily_readings WHERE church_id=$1", [A])).rows[0].n).toBe(1);
    await syncAelfReadings(A, ok(SAMPLE));
    expect((await owner.query("SELECT body FROM daily_readings WHERE church_id=$1 AND reading_date=$2", [A, today])).rows[0].body).toBe("Texte saisi à la main");
  });
  it("une zone inconnue retombe sur romain (aucune injection dans l'adresse)", async () => {
    process.env.AELF_SYNC = "1"; process.env.AELF_ZONE = "../x";
    await owner.query("DELETE FROM daily_readings WHERE church_id=$1", [A]);
    const urls: string[] = [];
    await syncAelfReadings(A, async (u) => { urls.push(u); return ok(SAMPLE)(u); });
    expect(urls.every((u) => u.endsWith("/romain"))).toBe(true);
    delete process.env.AELF_ZONE;
  });
});
