import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { createEvent, listEvents, listRegistrations, register, unregister, updateEvent } from "@/lib/events";
import { createGroup, listGroups, updateGroup } from "@/lib/groups";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_events_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let admin: SessionInfo, media: SessionInfo, member: SessionInfo, adminB: SessionInfo;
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
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write"]], ["media", ["content.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("media@a.test", A, "media");
  await mkUser("membre@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  const s1 = await sess(A, "admin@a.test"); admin = s1.info; adminToken = s1.token;
  media = (await sess(A, "media@a.test")).info;
  const s3 = await sess(A, "membre@a.test"); member = s3.info; memberToken = s3.token;
  adminB = (await sess(B, "admin@b.test")).info;
  process.env.CHURCH_SLUG = "eg-a";
});
const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const past = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
let evId = "";

describe("événements", () => {
  it("seul content.write crée ; un membre est refusé", async () => {
    await expect(createEvent(member, { title: "x", startsAt: future(1) })).rejects.toMatchObject({ status: 403 });
    const e = await createEvent(admin, { title: "Culte spécial", startsAt: future(3), location: "Temple", capacity: 2, registrationOpen: true, status: "published" });
    evId = e.id; expect(e.registeredCount).toBe(0); expect(e.registered).toBe(false);
  });
  it("valide les données (fin avant début, champs inconnus)", async () => {
    await expect(createEvent(admin, { title: "x", startsAt: future(2), endsAt: future(1) })).rejects.toMatchObject({ status: 400 });
    await expect(createEvent(admin, { title: "x", startsAt: "demain" })).rejects.toMatchObject({ status: 400 });
    await expect(createEvent(admin, { title: "x", startsAt: future(1), churchId: B })).rejects.toMatchObject({ status: 400 });
  });
  it("les membres ne voient pas les brouillons ni les événements passés", async () => {
    await createEvent(admin, { title: "Brouillon", startsAt: future(5) });
    await createEvent(admin, { title: "Ancien", startsAt: past(10), status: "published" });
    expect((await listEvents(member)).map((e: { title: string }) => e.title)).toEqual(["Culte spécial"]);
    const all = await listEvents(admin, { all: true });
    expect(all.map((e: { title: string }) => e.title).sort()).toEqual(["Ancien", "Brouillon", "Culte spécial"]);
    expect((await listEvents(member, { all: true })).length).toBe(1);   // all ignoré sans permission
  });
  it("inscription idempotente et désinscription", async () => {
    expect((await register(member, evId)).registeredCount).toBe(1);
    const again = await register(member, evId);
    expect(again.registeredCount).toBe(1); expect(again.registered).toBe(true);
    expect((await unregister(member, evId)).registeredCount).toBe(0);
  });
  it("la capacité n'est jamais dépassée, même en concurrence", async () => {
    const extra: SessionInfo[] = [];
    for (let i = 0; i < 4; i++) { await mkUser(`m${i}@a.test`, A, "member"); extra.push((await sess(A, `m${i}@a.test`)).info); }
    const res = await Promise.allSettled(extra.map((u) => register(u, evId)));
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(2);
    expect(res.filter((r) => r.status === "rejected" && (r.reason as { status: number }).status === 409).length).toBe(2);
    const n = (await owner.query("SELECT count(*)::int n FROM event_registrations WHERE event_id=$1", [evId])).rows[0].n;
    expect(n).toBe(2);
  });
  it("inscriptions fermées, brouillon et événement terminé refusent l'inscription", async () => {
    const closed = await createEvent(admin, { title: "Fermé", startsAt: future(2), status: "published", registrationOpen: false });
    await expect(register(member, closed.id)).rejects.toMatchObject({ status: 409 });
    const draft = await createEvent(admin, { title: "Brouillon 2", startsAt: future(2), registrationOpen: true });
    await expect(register(member, draft.id)).rejects.toMatchObject({ status: 404 });
    const old = (await owner.query("INSERT INTO events(church_id,title,starts_at,status,registration_open) VALUES ($1,'Passé',$2,'published',true) RETURNING id", [A, past(2)])).rows[0].id;
    await expect(register(member, old)).rejects.toMatchObject({ status: 409 });
  });
  it("on ne peut pas réduire la capacité sous le nombre d'inscrits", async () => {
    await expect(updateEvent(admin, evId, { capacity: 1 })).rejects.toMatchObject({ status: 400 });
    expect((await updateEvent(admin, evId, { capacity: 5 })).capacity).toBe(5);
    expect((await updateEvent(admin, evId, { capacity: null })).capacity).toBeNull();
  });
  it("annuler un événement le garde visible avec le statut cancelled", async () => {
    expect((await updateEvent(admin, evId, { status: "cancelled" })).status).toBe("cancelled");
    expect((await listEvents(member)).find((e: { id: string }) => e.id === evId)?.status).toBe("cancelled");
    await updateEvent(admin, evId, { status: "published" });
  });
  it("la liste des inscrits exige content.write et est tracée dans l'audit", async () => {
    await expect(listRegistrations(member, evId)).rejects.toMatchObject({ status: 403 });
    const list = await listRegistrations(admin, evId);
    expect(list.length).toBe(2); expect(Object.keys(list[0]).sort()).toEqual(["displayName", "email", "registeredAt"]);
    expect((await owner.query("SELECT count(*)::int n FROM audit_logs WHERE action='event.registrations.read' AND entity_id=$1", [evId])).rows[0].n).toBe(1);
  });
  it("isolation : l'église B ne voit ni ne modifie les événements de A", async () => {
    expect((await listEvents(adminB, { all: true })).length).toBe(0);
    await expect(updateEvent(adminB, evId, { title: "piraté" })).rejects.toMatchObject({ status: 404 });
    await expect(register(adminB, evId)).rejects.toMatchObject({ status: 404 });
    await expect(listRegistrations(adminB, evId)).rejects.toMatchObject({ status: 404 });
  });
  it("la base refuse une inscription rattachée à un événement d'une autre église", async () => {
    const u = (await owner.query("SELECT id FROM users WHERE email='admin@b.test'")).rows[0].id;
    await expect(owner.query("INSERT INTO event_registrations(church_id,event_id,user_id) VALUES ($1,$2,$3)", [B, evId, u])).rejects.toThrow();
  });
});

describe("groupes et ministères", () => {
  let gid = "";
  it("création, publication, visibilité", async () => {
    await expect(createGroup(member, { name: "x" })).rejects.toMatchObject({ status: 403 });
    const g = await createGroup(admin, { name: "Chorale", kind: "ministry", schedule: "Jeudi 18 h 30", location: "Grande salle" });
    gid = g.id; expect(g.status).toBe("draft");
    expect(await listGroups(member)).toEqual([]);
    await updateGroup(admin, gid, { status: "published" });
    expect((await listGroups(member)).map((x: { name: string }) => x.name)).toEqual(["Chorale"]);
    await expect(updateGroup(admin, gid, { kind: "autre" })).rejects.toMatchObject({ status: 400 });
  });
  it("isolation entre églises", async () => {
    expect(await listGroups(adminB, { all: true })).toEqual([]);
    await expect(updateGroup(adminB, gid, { name: "piraté" })).rejects.toMatchObject({ status: 404 });
  });
});
