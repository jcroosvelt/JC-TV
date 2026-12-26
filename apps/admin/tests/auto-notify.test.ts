import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { listCampaigns, myInbox, registerDevice } from "@/lib/notifications";
import { setPushProvider, type PushMessage, type PushProvider } from "@/lib/push";
import { getAutoNotifications, setAutoNotifications, remindTomorrowEvents } from "@/lib/auto-notify";
import { createMedia, updateMedia } from "@/lib/media";
import { addSegment, startLiveAudio, stopLiveAudio } from "@/lib/live-audio";
import { createPastoralRequest, updatePastoralRequestStaff } from "@/lib/requests";
import { updateOrderStatus } from "@/lib/shop";
import { processDeletion } from "@/lib/profile";
const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_auto_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let admin: SessionInfo, m1: SessionInfo, m2: SessionInfo, m3: SessionInfo, adminB: SessionInfo;
const tok = (c: string) => c.repeat(30);

async function mkUser(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
}
async function sess(church: string, email: string) { const t = (await login(church, email, PW)).token; return (await validateSession(church, t))!; }

/** Faux fournisseur : enregistre ce qui part, simule jeton invalide / échec. */
function fake(): PushProvider & { sent: { token: string; msg: PushMessage }[] } {
  const sent: { token: string; msg: PushMessage }[] = [];
  return { name: "fake", sent, async send(token, msg) {
    sent.push({ token, msg });
    if (token.startsWith("x")) return { ok: false, invalidToken: true, error: "UNREGISTERED" };
    if (token.startsWith("f")) return { ok: false, invalidToken: false, error: "UNAVAILABLE" };
    return { ok: true };
  } };
}

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x'),('content.write','x'),('requests.read','x'),('shop.write','x'),('media.write','x'),('moderation.write','x') ON CONFLICT DO NOTHING");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write", "requests.read", "shop.write", "media.write", "moderation.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("m1@a.test", A, "member"); await mkUser("m2@a.test", A, "member");
  await mkUser("m3@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  admin = await sess(A, "admin@a.test"); m1 = await sess(A, "m1@a.test"); m2 = await sess(A, "m2@a.test"); m3 = await sess(A, "m3@a.test"); adminB = await sess(B, "admin@b.test");
});
afterAll(async () => {
  setPushProvider(undefined);
  await appPool?.end(); await owner?.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

const MP3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)]);
const push = fake();
const titles = () => push.sent.map((x) => x.msg.title);
const reset = () => { push.sent.length = 0; };

describe("notifications automatiques", () => {
  beforeAll(async () => {
    setPushProvider(push);
    for (const [who, c] of [[m1, "a"], [m2, "b"]] as const) await registerDevice(who, { platform: "android", token: tok(c) });
  });

  it("radio : une notification quand elle passe à l'antenne, pas de répétition avant 2 h", async () => {
    reset();
    const one = await startLiveAudio(admin, { title: "Chapelet", mode: "playlist" }, "https://x.test");
    expect(push.sent).toHaveLength(0);                                            // démarrée mais encore muette
    await addSegment(admin, one.id, 0, 5000, MP3, true, "a");
    expect(titles()).toEqual(["La radio est à l'antenne", "La radio est à l'antenne"]);
    await addSegment(admin, one.id, 1, 5000, MP3);
    await stopLiveAudio(admin, one.id);
    const two = await startLiveAudio(admin, { title: "Vêpres", mode: "playlist" }, "https://x.test");
    await addSegment(admin, two.id, 0, 5000, MP3, true, "b");
    await stopLiveAudio(admin, two.id);
    expect(push.sent).toHaveLength(2);
  });

  it("direct vidéo : au passage en direct seulement, et l'interrupteur coupe l'envoi", async () => {
    reset();
    const base = { kind: "live", mediaType: "video", title: "Messe", playbackUrl: "https://x.test/v", rights: "droits de la paroisse", status: "published" };
    const m = await createMedia(admin, { ...base, liveStatus: "scheduled" });
    expect(push.sent).toHaveLength(0);
    await updateMedia(admin, m.id, { liveStatus: "live" });
    expect(titles()).toEqual(["Le direct a commencé", "Le direct a commencé"]);
    await updateMedia(admin, m.id, { title: "Messe solennelle" });
    expect(push.sent).toHaveLength(2);
    expect(await setAutoNotifications(admin, { liveVideo: false })).toMatchObject({ liveVideo: false, radio: true });
    await createMedia(admin, { ...base, title: "Veillée", liveStatus: "live" });
    expect(push.sent).toHaveLength(2);
    await expect(setAutoNotifications(m1, { radio: false })).rejects.toMatchObject({ status: 403 });
    expect((await getAutoNotifications(adminB)).liveVideo).toBe(true);
  });

  it("rappel la veille : inscrits seulement s'il y en a, une seule fois", async () => {
    reset();
    const mk = async (title: string, days: number) => (await owner.query(
      `INSERT INTO events(church_id,title,starts_at,status,location) VALUES ($1,$2, (((now() AT TIME ZONE 'America/Port-au-Prince')::date + $3::int) + time '18:30') AT TIME ZONE 'America/Port-au-Prince','published','Église') RETURNING id`, [A, title, days])).rows[0].id;
    const tomorrow = await mk("Retraite", 1);
    await mk("Plus tard", 3);
    await owner.query("INSERT INTO event_registrations(church_id,event_id,user_id) VALUES ($1,$2,$3)", [A, tomorrow, m2.userId]);
    expect(await remindTomorrowEvents(A)).toEqual({ sent: 1 });
    expect(push.sent.map((x) => [x.token, x.msg.title, x.msg.body])).toEqual([[tok("b"), "Demain : Retraite", "À 18 h 30 — Église"]]);
    expect(await remindTomorrowEvents(A)).toEqual({ sent: 0 });
  });

  it("demande pastorale : seule la personne concernée, sans le contenu de la réponse", async () => {
    reset();
    const r = await createPastoralRequest(m1, { kind: "appointment", subject: "Rendez-vous", message: "Bonjour", contactPreference: "app" });
    await updatePastoralRequestStaff(admin, r.id, { response: "Venez mardi, secret." });
    expect(push.sent).toHaveLength(1);
    expect(push.sent[0]!.token).toBe(tok("a"));
    expect(JSON.stringify(push.sent[0]!.msg)).not.toContain("secret");
    await updatePastoralRequestStaff(admin, r.id, { response: "Venez mardi, secret." });
    expect(push.sent).toHaveLength(1);
    expect((await myInbox(m1)).map((n) => n.title)).toContain("Votre demande a été mise à jour");
    expect((await myInbox(m2)).map((n) => n.title)).not.toContain("Votre demande a été mise à jour");
    expect((await listCampaigns(admin)).some((c) => c.category === "personal")).toBe(false);
  });

  it("commande prête : la personne qui a commandé ; effacée avec son compte", async () => {
    reset();
    const order = (await owner.query("INSERT INTO orders(church_id,user_id,status,total_cents,currency,fulfillment,contact_name,contact_phone) VALUES ($1,$2,'paid',500,'HTG','pickup','M','1') RETURNING id", [A, m2.userId])).rows[0].id;
    await updateOrderStatus(admin, order, { status: "ready" });
    expect(push.sent.map((x) => [x.token, x.msg.title])).toEqual([[tok("b"), "Votre commande est prête"]]);
    await updateOrderStatus(admin, order, { status: "completed" });
    expect(push.sent).toHaveLength(1);
    const d = (await owner.query("INSERT INTO deletion_requests(church_id,user_id) VALUES ($1,$2) RETURNING id", [A, m2.userId])).rows[0].id;
    await processDeletion(admin, d, "process");
    expect((await owner.query("SELECT 1 FROM notification_campaigns WHERE user_id = $1", [m2.userId])).rowCount).toBe(0);
  });
});
