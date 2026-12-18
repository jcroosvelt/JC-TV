import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { blockUser, createSanction, handleReport, hideMessage, listMessages, listReports, listSanctions, postMessage, purgeChat, reportMessage, revokeSanction, unblockUser } from "@/lib/chat";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_chat_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string, live: string, replay: string, scheduled: string;
let mod: SessionInfo, m1: SessionInfo, m2: SessionInfo, modB: SessionInfo;

async function mkUser(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id", [email, email.split("@")[0], await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
}
async function sess(church: string, email: string) { return (await validateSession(church, (await login(church, email, PW)).token))!; }
const media = async (church: string, kind: string, liveStatus: string | null, status = "published") =>
  (await owner.query(
    `INSERT INTO media_items(church_id,kind,title,playback_url,rights,live_status,status) VALUES ($1,$2,'Culte','https://cdn.example.org/a.m3u8','Droits propres',$3,$4) RETURNING id`, [church, kind, liveStatus, status])).rows[0].id;
/** Le limiteur de débit (2 s) est contourné en reculant la date du dernier message. */
const relax = () => owner.query("UPDATE live_chat_messages SET created_at = created_at - interval '10 seconds'");

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('moderation.write','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    for (const [code, perms] of [["moderator", ["moderation.write"]], ["member", []]] as [string, string[]][]) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("mod@a.test", A, "moderator"); await mkUser("m1@a.test", A, "member"); await mkUser("m2@a.test", A, "member"); await mkUser("mod@b.test", B, "moderator");
  mod = await sess(A, "mod@a.test"); m1 = await sess(A, "m1@a.test"); m2 = await sess(A, "m2@a.test"); modB = await sess(B, "mod@b.test");
  live = await media(A, "live", "live"); replay = await media(A, "teaching", null); scheduled = await media(A, "live", "scheduled");
});
afterAll(async () => {
  await appPool?.end(); await owner?.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

let msgId = "";
describe("chat du direct", () => {
  it("publier : validation, direct en cours uniquement, limite de débit", async () => {
    await expect(postMessage(m1, live, { body: "   " })).rejects.toMatchObject({ status: 400 });
    await expect(postMessage(m1, live, { body: "x".repeat(501) })).rejects.toMatchObject({ status: 400 });
    await expect(postMessage(m1, live, { body: "a", admin: true })).rejects.toMatchObject({ status: 400 });
    await expect(postMessage(m1, replay, { body: "Bonjour" })).rejects.toMatchObject({ status: 404 });        // pas un direct
    await expect(postMessage(m1, scheduled, { body: "Bonjour" })).rejects.toMatchObject({ status: 409 });     // pas encore en cours
    await expect(postMessage(m1, B, { body: "Bonjour" })).rejects.toMatchObject({ status: 404 });
    const m = await postMessage(m1, live, { body: "Bonjour à tous <b>gras</b>" });
    msgId = m.id;
    expect(m).toMatchObject({ authorName: "m1", body: "Bonjour à tous <b>gras</b>" });   // texte brut : l'affichage ne l'interprète pas
    await expect(postMessage(m1, live, { body: "Encore" })).rejects.toMatchObject({ status: 429 });
  });
  it("lire : messages visibles, sondage incrémental, isolation entre églises", async () => {
    await relax(); await postMessage(m2, live, { body: "Amen" });
    const all = await listMessages(m1, live);
    expect(all).toMatchObject({ open: true, canPost: true, muted: false });
    expect(all.messages.map((x: { body: string }) => x.body)).toEqual(["Bonjour à tous <b>gras</b>", "Amen"]);
    const inc = await listMessages(m1, live, all.messages[0].cursor);
    expect(inc.messages.map((x: { body: string }) => x.body)).toEqual(["Amen"]);
    await expect(listMessages(modB, live)).rejects.toMatchObject({ status: 404 });
    expect((await listMessages(m1, scheduled)).canPost).toBe(false);
    await expect(listMessages(m1, live, "pas-une-date")).rejects.toMatchObject({ status: 400 });
  });
  it("bloquer un membre masque ses messages pour soi seulement", async () => {
    await expect(blockUser(m1, m1.userId)).rejects.toMatchObject({ status: 400 });
    await blockUser(m1, m2.userId);
    expect((await listMessages(m1, live)).messages.map((x: { body: string }) => x.body)).toEqual(["Bonjour à tous <b>gras</b>"]);
    expect((await listMessages(m2, live)).messages).toHaveLength(2);
    await unblockUser(m1, m2.userId);
    expect((await listMessages(m1, live)).messages).toHaveLength(2);
  });
});

describe("signalement et modération", () => {
  let reportId = "";
  it("signaler : pas son propre message, une seule fois par membre ; consultation réservée à moderation.write", async () => {
    await expect(reportMessage(m1, msgId, { reason: "abuse" })).rejects.toMatchObject({ status: 400 });
    await expect(reportMessage(m2, msgId, { reason: "inconnue" })).rejects.toMatchObject({ status: 400 });
    await reportMessage(m2, msgId, { reason: "abuse", details: "Propos déplacés" });
    await reportMessage(m2, msgId, { reason: "spam" });                      // doublon ignoré
    await expect(reportMessage(modB, msgId, { reason: "spam" })).rejects.toMatchObject({ status: 404 });
    await expect(listReports(m1)).rejects.toMatchObject({ status: 403 });
    const reps = await listReports(mod);
    expect(reps).toHaveLength(1);
    expect(reps[0]).toMatchObject({ body: "Bonjour à tous <b>gras</b>", reportCount: 1, reason: "abuse" });
    reportId = reps[0].id;
    expect(await listReports(modB)).toEqual([]);
  });
  it("rejeter ou masquer ; la sanction accompagne le masquage", async () => {
    await expect(handleReport(m1, reportId, { action: "hide" })).rejects.toMatchObject({ status: 403 });
    await expect(handleReport(mod, reportId, { action: "dismiss", sanction: { kind: "mute", reason: "x" } })).rejects.toMatchObject({ status: 400 });
    await expect(handleReport(modB, reportId, { action: "hide" })).rejects.toMatchObject({ status: 404 });
    const r = await handleReport(mod, reportId, { action: "hide", sanction: { kind: "mute", hours: 1, reason: "Propos déplacés" } });
    expect(r).toMatchObject({ status: "actioned", sanction: { kind: "mute", userId: m1.userId } });
    expect((await listMessages(m2, live)).messages.map((x: { body: string }) => x.body)).toEqual(["Amen"]);   // message masqué pour tous
    await expect(handleReport(mod, reportId, { action: "hide" })).rejects.toMatchObject({ status: 404 });      // déjà traité
  });
  it("mute = lecture seule ; ban = plus d'accès ; révocation ; durée", async () => {
    await relax();
    await expect(postMessage(m1, live, { body: "Je réponds" })).rejects.toMatchObject({ status: 403 });
    expect(await listMessages(m1, live)).toMatchObject({ canPost: false, muted: true });
    expect(await listSanctions(mod)).toHaveLength(1);
    expect(await listSanctions(modB)).toEqual([]);
    const s = (await listSanctions(mod))[0];
    await expect(revokeSanction(modB, s.id)).rejects.toMatchObject({ status: 404 });
    await revokeSanction(mod, s.id);
    await expect(postMessage(m1, live, { body: "Merci" })).resolves.toBeTruthy();
    await createSanction(mod, { userId: m1.userId, kind: "ban", reason: "Récidive" });
    await expect(listMessages(m1, live)).rejects.toMatchObject({ status: 403 });
    await expect(createSanction(mod, { userId: mod.userId, kind: "ban", reason: "x" })).rejects.toMatchObject({ status: 400 });
    await expect(createSanction(mod, { userId: modB.userId, kind: "ban", reason: "x" })).rejects.toMatchObject({ status: 404 });  // membre d'une autre église
    // sanction expirée = sans effet
    await owner.query("UPDATE chat_sanctions SET expires_at = now() - interval '1 minute' WHERE kind = 'ban'");
    await expect(listMessages(m1, live)).resolves.toBeTruthy();
  });
  it("masquage direct par un modérateur", async () => {
    await relax();
    const m = await postMessage(m2, live, { body: "Hors sujet" });
    await expect(hideMessage(m1, m.id)).rejects.toMatchObject({ status: 403 });
    await hideMessage(mod, m.id);
    expect((await listMessages(m1, live)).messages.map((x: { body: string }) => x.body)).not.toContain("Hors sujet");
    expect((await owner.query("SELECT count(*)::int n FROM audit_logs WHERE action LIKE 'chat.%'")).rows[0].n).toBeGreaterThan(3);
  });
  it("rétention : messages > 30 jours supprimés, sauf signalement ouvert", async () => {
    const keep = (await postMessage(m2, live, { body: "À garder" }).catch(async () => { await relax(); return postMessage(m2, live, { body: "À garder" }); })).id;
    await reportMessage(m1, keep, { reason: "other" });
    await owner.query("UPDATE live_chat_messages SET created_at = now() - interval '31 days'");
    const n = await purgeChat(A);
    expect(n).toBeGreaterThan(0);
    expect((await owner.query("SELECT id FROM live_chat_messages")).rows.map((r) => r.id)).toEqual([keep]);
  });
});
