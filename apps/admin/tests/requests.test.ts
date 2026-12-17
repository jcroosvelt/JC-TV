import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { changePassword, exportMyData, getProfile, listDeletionRequests, listSessions, myDeletionRequest, processDeletion, requestDeletion, revokeSession, updateProfile } from "@/lib/profile";
import { cancelMyPastoralRequest, createPastoralRequest, createPrayerRequest, deleteMyPrayerRequest, inbox, myRequests, publicPrayerWall, purgeExpiredRequests, updatePastoralRequestStaff, updatePrayerRequestStaff } from "@/lib/requests";
import { GET as inboxRoute } from "@/app/api/admin/requests/route";
import { POST as prayerRoute } from "@/app/api/prayer-requests/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_req_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let otherToken = ""; let other: SessionInfo, editor: SessionInfo, admin: SessionInfo, media: SessionInfo, member: SessionInfo, adminB: SessionInfo;
let adminToken = "", memberToken = "";

async function mkUser(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
}
async function sess(church: string, email: string) {
  const t = (await login(church, email, PW)).token;
  return { token: t, info: (await validateSession(church, t))! };
}
const req = (path: string, token: string, init: RequestInit = {}) =>
  new Request("http://x" + path, { ...init, headers: { host: "x", "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x'),('content.write','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write"]], ["pastor", ["requests.read"]], ["editor", ["content.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("pastor@a.test", A, "pastor");
  await mkUser("membre@a.test", A, "member"); await mkUser("editor@a.test", A, "editor"); await mkUser("autre@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  const s1 = await sess(A, "admin@a.test"); admin = s1.info; adminToken = s1.token;
  media = (await sess(A, "pastor@a.test")).info; editor = (await sess(A, "editor@a.test")).info; const so = await sess(A, "autre@a.test"); other = so.info; otherToken = so.token;
  const s3 = await sess(A, "membre@a.test"); member = s3.info; memberToken = s3.token;
  adminB = (await sess(B, "admin@b.test")).info;
  process.env.CHURCH_SLUG = "eg-a";
});
const pastor = () => media;   // alias lisible : le rôle « pastor » porte requests.read
let pid = "", sid = "";

describe("intentions de prière", () => {
  it("privées par défaut : l'auteur seul les voit, ni les autres membres ni l'administrateur sans requests.read", async () => {
    const r = await createPrayerRequest(member, { body: "Priez pour ma famille.", category: "family" });
    pid = r.id; expect(r.sharePublic).toBe(false); expect(r.moderation).toBe("none");
    expect((await myRequests(member)).prayer.length).toBe(1);
    expect((await myRequests(other)).prayer.length).toBe(0);
    await expect(inbox(admin)).rejects.toMatchObject({ status: 403 });
    await expect(inbox(member)).rejects.toMatchObject({ status: 403 });
    expect((await publicPrayerWall(other)).length).toBe(0);
  });
  it("le personnel autorisé voit la boîte de réception, et chaque lecture est tracée sans contenu", async () => {
    const box = await inbox(pastor());
    expect(box.prayer.length).toBe(1); expect(box.prayer[0].displayName).toBe("membre@a.test");
    const n = (await owner.query("SELECT count(*)::int n FROM audit_logs WHERE action='requests.inbox.read'")).rows[0].n;
    expect(n).toBe(1);
    const leaked = (await owner.query("SELECT count(*)::int n FROM audit_logs WHERE metadata::text ILIKE '%famille%' OR entity_id ILIKE '%famille%'")).rows[0].n;
    expect(leaked).toBe(0);
  });
  it("route : refus sans permission (403) et sans session (401)", async () => {
    expect((await inboxRoute(req("/api/admin/requests", memberToken))).status).toBe(403);
    expect((await inboxRoute(req("/api/admin/requests", adminToken))).status).toBe(403);
    expect((await inboxRoute(req("/api/admin/requests", "faux"))).status).toBe(401);
    const r = await prayerRoute(req("/api/prayer-requests", memberToken, { method: "POST", body: JSON.stringify({ body: "Merci Seigneur", category: "thanksgiving" }) }));
    expect(r.status).toBe(201);
    const bad = await prayerRoute(req("/api/prayer-requests", memberToken, { method: "POST", body: JSON.stringify({ body: "x", sharePublic: "oui" }) }));
    expect(bad.status).toBe(400);
  });
  it("jamais de publication sans consentement ; avec consentement, après approbation, anonyme", async () => {
    await expect(updatePrayerRequestStaff(pastor(), pid, { moderation: "approved" })).rejects.toMatchObject({ status: 409 });
    await expect(owner.query("UPDATE prayer_requests SET moderation='approved' WHERE id=$1", [pid])).rejects.toThrow();   // contrainte en base
    const shared = await createPrayerRequest(other, { body: "Pour la paix du quartier.", sharePublic: true });
    expect(shared.moderation).toBe("pending");
    expect((await publicPrayerWall(member)).length).toBe(0);                     // en attente : invisible
    await updatePrayerRequestStaff(pastor(), shared.id, { moderation: "approved" });
    const wall = await publicPrayerWall(member);
    expect(wall.length).toBe(1); expect(Object.keys(wall[0]).sort()).toEqual(["body", "category", "createdAt", "id"]);   // aucun auteur
    const c = (await owner.query("SELECT granted FROM consent_records WHERE subject_id=$1", [shared.id])).rows;
    expect(c).toEqual([{ granted: true }]);
    await updatePrayerRequestStaff(pastor(), shared.id, { moderation: "rejected" });
    expect((await publicPrayerWall(member)).length).toBe(0);
  });
  it("l'auteur peut supprimer sa demande, pas celle d'un autre", async () => {
    await expect(deleteMyPrayerRequest(other, pid)).rejects.toMatchObject({ status: 404 });
    await updatePrayerRequestStaff(pastor(), pid, { status: "prayed" });
    expect((await myRequests(member)).prayer.find((x: { id: string }) => x.id === pid)?.status).toBe("prayed");
  });
  it("validation : texte vide ou trop long, champs inconnus", async () => {
    await expect(createPrayerRequest(member, { body: "   " })).rejects.toMatchObject({ status: 400 });
    await expect(createPrayerRequest(member, { body: "x".repeat(2001) })).rejects.toMatchObject({ status: 400 });
    await expect(createPrayerRequest(member, { body: "ok", userId: other.userId })).rejects.toMatchObject({ status: 400 });
  });
});

describe("assistance pastorale", () => {
  let rid = "";
  it("demande de rendez-vous : privée, contact requis si téléphone", async () => {
    await expect(createPastoralRequest(member, { kind: "appointment", subject: "RDV", contactPreference: "phone" })).rejects.toMatchObject({ status: 400 });
    await expect(createPastoralRequest(member, { kind: "inconnu", subject: "x" })).rejects.toMatchObject({ status: 400 });
    const r = await createPastoralRequest(member, { kind: "ceremony", subject: "Baptême", message: "Pour ma fille", contactPreference: "phone", contactValue: "+509 0000 0000" });
    rid = r.id; expect(r.status).toBe("new");
    expect((await myRequests(other)).pastoral.length).toBe(0);
    expect((await inbox(pastor())).pastoral.length).toBe(1);
  });
  it("le pasteur répond et change l'état ; l'auteur voit la réponse ; l'admin sans requests.read est refusé", async () => {
    await expect(updatePastoralRequestStaff(admin, rid, { status: "done" })).rejects.toMatchObject({ status: 403 });
    await updatePastoralRequestStaff(pastor(), rid, { status: "scheduled", response: "Rendez-vous samedi 10 h." });
    const mine = (await myRequests(member)).pastoral[0];
    expect(mine.status).toBe("scheduled"); expect(mine.response).toBe("Rendez-vous samedi 10 h.");
    await expect(updatePastoralRequestStaff(pastor(), rid, {})).rejects.toMatchObject({ status: 400 });
  });
  it("l'auteur annule sa demande ; pas celle d'un autre", async () => {
    await expect(cancelMyPastoralRequest(other, rid)).rejects.toMatchObject({ status: 404 });
    await cancelMyPastoralRequest(member, rid);
    expect((await myRequests(member)).pastoral[0].status).toBe("cancelled");
    expect((await inbox(pastor())).pastoral.length).toBe(0);
  });
  it("isolation : l'église B ne voit rien et ne peut rien modifier", async () => {
    const adminBWithPerm = { ...adminB, permissions: ["requests.read"] };
    expect((await inbox(adminBWithPerm)).pastoral.length).toBe(0);
    await expect(updatePastoralRequestStaff(adminBWithPerm, rid, { status: "done" })).rejects.toMatchObject({ status: 404 });
    await expect(updatePrayerRequestStaff(adminBWithPerm, pid, { status: "archived" })).rejects.toMatchObject({ status: 404 });
  });
  it("conservation limitée : les demandes expirées sont purgées, les autres restent", async () => {
    await owner.query("UPDATE pastoral_requests SET delete_after = now() - interval '1 day'");
    await owner.query("UPDATE prayer_requests SET delete_after = now() - interval '1 day' WHERE id=$1", [pid]);
    const r = await purgeExpiredRequests(A);
    expect(r.pastoral).toBe(1); expect(r.prayer).toBe(1);
    expect((await owner.query("SELECT count(*)::int n FROM prayer_requests")).rows[0].n).toBeGreaterThan(0);
  });
});

describe("profil et sécurité du compte", () => {
  it("modification du nom et de la langue, valeurs contrôlées", async () => {
    const p = await updateProfile(member, { displayName: "Marie Dupont", locale: "ht" });
    expect(p.displayName).toBe("Marie Dupont"); expect((await getProfile(member)).locale).toBe("ht");
    await expect(updateProfile(member, { locale: "xx" })).rejects.toMatchObject({ status: 400 });
    await expect(updateProfile(member, { email: "x@y.z" })).rejects.toMatchObject({ status: 400 });
    await expect(updateProfile(member, {})).rejects.toMatchObject({ status: 400 });
  });
  it("changement de mot de passe : ancien requis, autres sessions fermées, session courante conservée", async () => {
    const second = await sess(A, "membre@a.test");
    await expect(changePassword(member, { current: "mauvais", next: "nouveau-mot-de-passe-1" })).rejects.toMatchObject({ status: 401 });
    await expect(changePassword(member, { current: PW, next: "court" })).rejects.toMatchObject({ status: 400 });
    const r = await changePassword(member, { current: PW, next: "nouveau-mot-de-passe-1" });
    expect(r.revokedSessions).toBeGreaterThanOrEqual(1);
    expect(await validateSession(A, second.token)).toBeNull();
    expect(await validateSession(A, memberToken)).not.toBeNull();
    await expect(login(A, "membre@a.test", PW)).rejects.toMatchObject({ status: 401 });
    await login(A, "membre@a.test", "nouveau-mot-de-passe-1");
  });
  it("gestion des sessions : liste, révocation de la sienne seulement", async () => {
    const list = await listSessions(member);
    expect(list.some((x: { current: boolean }) => x.current)).toBe(true);
    const mine = list.find((x: { current: boolean }) => !x.current);
    sid = mine.id;
    await expect(revokeSession(other, sid)).rejects.toMatchObject({ status: 404 });
    await revokeSession(member, sid);
    expect((await listSessions(member)).some((x: { id: string }) => x.id === sid)).toBe(false);
  });
  it("export de mes données : contenu complet, rien des autres, journalisé", async () => {
    await createPrayerRequest(member, { body: "Intention exportable" });
    const d = await exportMyData(member);
    expect(d.profile.email).toBe("membre@a.test"); expect(d.prayerRequests.map((x: { body: string }) => x.body)).toContain("Intention exportable");
    expect(JSON.stringify(d)).not.toContain("autre@a.test");
    expect(Object.keys(d.profile)).not.toContain("password_hash");
    expect((await owner.query("SELECT count(*)::int n FROM data_export_requests WHERE user_id=$1", [member.userId])).rows[0].n).toBe(1);
  });
});

describe("suppression de compte", () => {
  let did = "";
  it("demande unique en attente ; visible par la gestion des membres seulement", async () => {
    const d = await requestDeletion(other, { reason: "Je quitte l'église." });
    did = d.id; expect(d.status).toBe("pending");
    await expect(requestDeletion(other, {})).rejects.toMatchObject({ status: 409 });
    expect((await myDeletionRequest(other)).status).toBe("pending");
    await expect(listDeletionRequests(member)).rejects.toMatchObject({ status: 403 });
    expect((await listDeletionRequests(admin)).length).toBe(1);
    await expect(processDeletion(member, did, "process")).rejects.toMatchObject({ status: 403 });
  });
  it("exécution : données effacées, appartenance retirée, identité anonymisée, sessions fermées, audit conservé", async () => {
    await createPrayerRequest(other, { body: "À effacer" });
    await createPastoralRequest(other, { kind: "other", subject: "À effacer" });
    const out = await processDeletion(admin, did, "process");
    expect(out).toMatchObject({ status: "processed", anonymized: true });
    for (const t of ["prayer_requests", "pastoral_requests", "memberships", "consent_records"])
      expect((await owner.query(`SELECT count(*)::int n FROM ${t} WHERE user_id=$1`, [other.userId])).rows[0].n).toBe(0);
    const u = (await owner.query("SELECT email, display_name, password_hash, archived_at FROM users WHERE id=$1", [other.userId])).rows[0];
    expect(u.display_name).toBe("Ancien membre"); expect(u.email).toMatch(/^supprime-.*@invalid\.local$/); expect(u.password_hash).toBeNull(); expect(u.archived_at).not.toBeNull();
    expect(await validateSession(A, otherToken)).toBeNull();
    await expect(login(A, "autre@a.test", PW)).rejects.toMatchObject({ status: 401 });
    expect((await owner.query("SELECT count(*)::int n FROM audit_logs WHERE action='deletion.process'")).rows[0].n).toBe(1);
  });
  it("un compte membre de deux églises n'est pas anonymisé globalement", async () => {
    const uid = (await owner.query("SELECT id FROM users WHERE email='membre@a.test'")).rows[0].id;
    const rb = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code='member'", [B])).rows[0].id;
    await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [B, uid, rb]);
    const d = await requestDeletion(member, {});
    const out = await processDeletion(admin, d.id, "process");
    expect(out).toMatchObject({ status: "processed", anonymized: false });
    expect((await owner.query("SELECT display_name FROM users WHERE id=$1", [uid])).rows[0].display_name).toBe("Marie Dupont");
  });
  it("refus d'une demande, et un administrateur ne traite pas sa propre suppression", async () => {
    const d = await requestDeletion(admin, {});
    await expect(processDeletion(admin, d.id, "process")).rejects.toMatchObject({ status: 409 });
    expect((await processDeletion(admin, d.id, "reject")).status).toBe("rejected");
    await expect(processDeletion(admin, d.id, "reject")).rejects.toMatchObject({ status: 404 });
  });
  it("isolation : l'église B ne voit ni ne traite les demandes de A", async () => {
    const d = await requestDeletion(admin, {});
    expect(await listDeletionRequests(adminB)).toEqual([]);
    await expect(processDeletion(adminB, d.id, "process")).rejects.toMatchObject({ status: 404 });
  });
});
