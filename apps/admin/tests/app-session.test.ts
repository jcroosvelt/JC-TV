import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login } from "@/lib/auth";
import { GET, POST } from "@/app/api/auth/app-session/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_appsess_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
let owner: pg.Client, appPool: pg.Pool, token = "";

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 2 }); setPool(appPool);
  const church = (await owner.query("INSERT INTO churches(slug,name) VALUES ('eg-app','Église') RETURNING id")).rows[0].id;
  await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [church]);
  const role = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,'media','media') RETURNING id", [church])).rows[0].id;
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ('m@x.test','M',$1) RETURNING id", [await hashPassword("motdepasse-solide-1")])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, role]);
  process.env.CHURCH_SLUG = "eg-app";
  token = (await login(church, "m@x.test", "motdepasse-solide-1", "mobile")).token;
});
afterAll(async () => {
  await appPool.end(); await owner.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE ${DB} WITH (FORCE)`); await a.end();
});

const req = (headers: Record<string, string>, method = "GET") => new Request("http://x/api/auth/app-session", { method, headers: { host: "x", ...headers } });

describe("ouverture du tableau de bord depuis l'application", () => {
  it("transforme le jeton de l'app en cookie HttpOnly et renvoie au tableau de bord", async () => {
    const r = await GET(req({ authorization: `Bearer ${token}` }));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/dashboard?app=1");
    expect(r.headers.get("set-cookie")).toContain(`jctv_session=${token}`);
    expect(r.headers.get("set-cookie")).toContain("HttpOnly");
    expect((await POST(req({ authorization: `Bearer ${token}` }, "POST"))).status).toBe(204);
  });
  it("refuse un jeton invalide, et un cookie seul", async () => {
    for (const h of [{ authorization: "Bearer faux" }, { cookie: `jctv_session=${token}` }, {}] as Record<string, string>[]) {
      const r = await GET(req(h));
      expect(r.status).toBe(401);
      expect(r.headers.get("set-cookie")).toBeNull();
    }
  });
});
