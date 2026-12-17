import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

// scrypt (module crypto de Node, éprouvé). Format : scrypt$N$r$p$sel$hash
const N = 2 ** 15, R = 8, P = 1, KEYLEN = 64;
const opts: ScryptOptions = { N, r: R, p: P, maxmem: 128 * N * R * 2 };
const derive = (pw: string, salt: Buffer, o: ScryptOptions = opts) =>
  new Promise<Buffer>((res, rej) => scrypt(pw.normalize("NFKC"), salt, KEYLEN, o, (e, k) => (e ? rej(e) : res(k))));

export const MIN_PASSWORD_LENGTH = 10;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(pw, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored) { await derive(pw, Buffer.alloc(16)); return false; } // temps constant si compte inconnu
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await derive(pw, Buffer.from(salt, "base64"), { N: +n, r: +r, p: +p, maxmem: 128 * +n * +r * 2 });
  return key.length === expected.length && timingSafeEqual(key, expected);
}
