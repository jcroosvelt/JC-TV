import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { getDaily, listDaily, upsertPrayer, upsertReading } from "@/lib/daily";
import { GET as dailyRoute } from "@/app/api/daily/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_daily_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let editor: SessionInfo, member: SessionInfo, editorB: SessionInfo, memberToken = "";

const READING = { reference: "Jean 3, 16-18", translation: "Crampon 1923", source: "Domaine public", body: "Car Dieu a tant aimé le monde…", meditation: "L'amour d'abord.", commentary: "Note.", commentaryAuthor: "Père Jean" };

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

describe("lecture du jour", () => {
  it("un éditeur crée un brouillon invisible des membres", async () => {
    const r = await upsertReading(editor, "2026-12-20", READING);
    expect(r.status).toBe("draft"); expect(r.translation).toBe("Crampon 1923");
    expect((await getDaily(member, "2026-12-20")).reading).toBeNull();
  });
  it("publier rend la lecture visible, avec traduction, source et auteur", async () => {
    await upsertReading(editor, "2026-12-20", { ...READING, status: "published" });
    const d = await getDaily(member, "2026-12-20");
    expect(d.reading).toMatchObject({ date: "2026-12-20", reference: "Jean 3, 16-18", source: "Domaine public", commentaryAuthor: "Père Jean" });
  });
  it("mettre à jour la même date remplace (une lecture par jour)", async () => {
    await upsertReading(editor, "2026-12-20", { ...READING, reference: "Jean 3, 1", status: "published" });
    expect((await owner.query("SELECT count(*)::int n FROM daily_readings WHERE church_id=$1", [A])).rows[0].n).toBe(1);
    expect((await getDaily(member, "2026-12-20")).reading!.reference).toBe("Jean 3, 1");
  });
  it("refuse un texte sans traduction ou sans source (ADR-002)", async () => {
    await expect(upsertReading(editor, "2026-12-21", { ...READING, source: " " })).rejects.toMatchObject({ status: 400, message: /Source/ });
    await expect(upsertReading(editor, "2026-12-21", { ...READING, translation: "" })).rejects.toMatchObject({ status: 400, message: /Traduction/ });
  });
  it("un commentaire exige son auteur", async () => {
    await expect(upsertReading(editor, "2026-12-21", { ...READING, commentaryAuthor: "" })).rejects.toMatchObject({ status: 400, message: /Auteur/ });
    await expect(upsertReading(editor, "2026-12-21", { ...READING, commentary: "", commentaryAuthor: "" })).resolves.toBeTruthy();
  });
  it("valide les dates (format, jour inexistant) et les champs inconnus", async () => {
    for (const d of ["2026-13-01", "2026-02-30", "demain", "2026-1-1"]) await expect(upsertReading(editor, d, READING)).rejects.toMatchObject({ status: 400 });
    await expect(upsertReading(editor, "2026-12-22", { ...READING, church_id: B })).rejects.toMatchObject({ status: 400 });
    await expect(getDaily(member, "2026-02-30")).rejects.toMatchObject({ status: 400 });
  });
  it("un membre ne peut pas écrire ni lister les brouillons", async () => {
    await expect(upsertReading(member, "2026-12-22", READING)).rejects.toMatchObject({ status: 403 });
    await expect(upsertPrayer(member, "2026-12-22", { title: "x", body: "y" })).rejects.toMatchObject({ status: 403 });
    await expect(listDaily(member, "2026-12-01", "2026-12-31")).rejects.toMatchObject({ status: 403 });
  });
});

describe("prière du jour", () => {
  it("brouillon invisible, publié visible", async () => {
    await upsertPrayer(editor, "2026-12-20", { title: "Prière du matin", body: "Seigneur…" });
    expect((await getDaily(member, "2026-12-20")).prayer).toBeNull();
    await upsertPrayer(editor, "2026-12-20", { title: "Prière du matin", body: "Seigneur…", status: "published" });
    expect((await getDaily(member, "2026-12-20")).prayer).toMatchObject({ title: "Prière du matin" });
  });
  it("la liste éditeur montre les brouillons ; période bornée à 62 jours", async () => {
    await upsertPrayer(editor, "2026-12-25", { title: "Noël", body: "…" });
    const l = await listDaily(editor, "2026-12-01", "2026-12-31");
    expect(l.prayers.map((p) => p.status)).toEqual(expect.arrayContaining(["draft", "published"]));
    await expect(listDaily(editor, "2026-01-01", "2026-12-31")).rejects.toMatchObject({ status: 400 });
    await expect(listDaily(editor, "2026-12-31", "2026-12-01")).rejects.toMatchObject({ status: 400 });
  });
});

describe("fuseau horaire et isolation", () => {
  it("« aujourd'hui » suit le fuseau de l'église, pas celui du serveur", async () => {
    const a = await getDaily(member);
    const b = await getDaily((await validateSession(B, (await login(B, "ed@b.test", PW)).token))!);
    const nowKiritimati = new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10);
    const nowPago = new Date(Date.now() - 11 * 3600_000).toISOString().slice(0, 10);
    expect(a.date).toBe(nowKiritimati); expect(b.date).toBe(nowPago);
  });
  it("l'église B ne voit rien de l'église A et ne peut pas la modifier", async () => {
    expect((await getDaily(editorB, "2026-12-20")).reading).toBeNull();
    expect((await listDaily(editorB, "2026-12-01", "2026-12-31")).readings).toEqual([]);
    await upsertReading(editorB, "2026-12-20", { ...READING, reference: "Chez B", status: "published" });
    expect((await getDaily(member, "2026-12-20")).reading!.reference).toBe("Jean 3, 1");   // inchangé côté A
  });
  it("route HTTP : session requise, date invalide => 400", async () => {
    expect((await dailyRoute(new Request("http://x/api/daily"))).status).toBe(401);
    const h = { headers: { authorization: `Bearer ${memberToken}` } };
    const ok = await dailyRoute(new Request("http://x/api/daily?date=2026-12-20", h));
    expect((await ok.json()).reading.reference).toBe("Jean 3, 1");
    expect((await dailyRoute(new Request("http://x/api/daily?date=nimporte", h))).status).toBe(400);
  });
  it("prières programmées 7 jours d'avance : chacune n'apparaît que son jour, retirer la masque", async () => {
    const days = Array.from({ length: 7 }, (_, k) => new Date(Date.UTC(2027, 0, 10 + k)).toISOString().slice(0, 10));
    for (const [k, d] of days.entries()) await upsertPrayer(editor, d, { title: `Prière ${k}`, body: `Texte ${k}`, status: "published" });
    for (const [k, d] of days.entries()) expect((await getDaily(member, d)).prayer).toMatchObject({ title: `Prière ${k}` });
    expect((await getDaily(member, "2027-01-17")).prayer).toBeNull();
    const week = await listDaily(editor, days[0]!, days[6]!);
    expect(week.prayers.map((p: { status: string }) => p.status)).toEqual(Array(7).fill("published"));
    await upsertPrayer(editor, days[3]!, { title: "Prière 3", body: "Texte 3", status: "draft" });
    expect((await getDaily(member, days[3]!)).prayer).toBeNull();
  });
});
