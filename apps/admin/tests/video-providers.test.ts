import { describe, expect, it } from "vitest";
import { CloudflareStreamProvider, FakeVideoProvider, noVideoProvider, videoProviderFromEnv, VideoProviderError } from "@/lib/video-providers";

describe("fournisseurs vidéo (architecture Lot 9B)", () => {
  it("sans configuration : fonction désactivée, erreur claire", async () => {
    expect(videoProviderFromEnv({}).name).toBe("none");
    expect(videoProviderFromEnv({ VIDEO_PROVIDER: "cloudflare", CLOUDFLARE_ACCOUNT_ID: "a" }).name).toBe("none");   // configuration incomplète
    await expect(noVideoProvider.createDirectUpload({ maxDurationSec: 60, title: "x" })).rejects.toMatchObject({ code: "not_configured" });
    expect(videoProviderFromEnv({ VIDEO_PROVIDER: "cloudflare", CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_STREAM_TOKEN: "t", CLOUDFLARE_STREAM_CUSTOMER_CODE: "c" }).name).toBe("cloudflare");
  });
  it("faux fournisseur : envoi → traitement → prêt en HLS → suppression ; entrée de direct", async () => {
    const p = new FakeVideoProvider();
    const up = await p.createDirectUpload({ maxDurationSec: 3600, title: "Messe" });
    expect((await p.getAsset(up.uid)).state).toBe("processing");
    p.finish(up.uid);
    expect(await p.getAsset(up.uid)).toMatchObject({ state: "ready", hlsUrl: expect.stringMatching(/^https:.*\.m3u8$/) });
    await p.deleteAsset(up.uid);
    await expect(p.getAsset(up.uid)).rejects.toBeInstanceOf(VideoProviderError);
    const live = await p.createLiveInput({ title: "Messe du dimanche" });
    expect(live.hlsUrl).toMatch(/^https:/); expect(live.streamKey).toBeTruthy();
  });
  it("Cloudflare (faux fetch) : forme des requêtes, jeton en en-tête, adresses HLS, erreurs", async () => {
    const calls: { url: string; method?: string; auth?: string; body?: unknown }[] = [];
    const answer = (result: unknown, status = 200) => async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      calls.push({ url, method: init?.method, auth: init?.headers?.authorization, body: init?.body ? JSON.parse(init.body) : undefined });
      return { ok: status < 300, status, json: async () => ({ result }) };
    };
    const cfg = { accountId: "acc", token: "SECRET", customerCode: "cc" };
    const up = await new CloudflareStreamProvider(cfg, answer({ uid: "u1", uploadURL: "https://upload.cloudflarestream.com/x" })).createDirectUpload({ maxDurationSec: 600, title: "Titre" });
    expect(up).toMatchObject({ uid: "u1", uploadUrl: "https://upload.cloudflarestream.com/x" });
    expect(calls[0]).toMatchObject({ url: "https://api.cloudflare.com/client/v4/accounts/acc/stream/direct_upload", method: "POST", auth: "Bearer SECRET" });
    const ready = await new CloudflareStreamProvider(cfg, answer({ uid: "u1", status: { state: "ready" }, readyToStream: true, duration: 61.4 })).getAsset("u1");
    expect(ready).toMatchObject({ state: "ready", hlsUrl: "https://customer-cc.cloudflarestream.com/u1/manifest/video.m3u8", durationSec: 61 });
    expect((await new CloudflareStreamProvider(cfg, answer({ uid: "u2", status: { state: "inprogress" }, readyToStream: false })).getAsset("u2")).hlsUrl).toBeNull();
    await expect(new CloudflareStreamProvider(cfg, answer({}, 404)).getAsset("zz")).rejects.toMatchObject({ code: "not_found" });
    await expect(new CloudflareStreamProvider(cfg, answer({}, 500)).deleteAsset("zz")).rejects.toMatchObject({ code: "provider_error" });
    const live = await new CloudflareStreamProvider(cfg, answer({ uid: "l1", rtmps: { url: "rtmps://live.cloudflare.com:443/live/", streamKey: "k" }, webRTC: { url: "https://w/whip" } })).createLiveInput({ title: "Direct" });
    expect(live).toMatchObject({ uid: "l1", streamKey: "k", whipUrl: "https://w/whip", hlsUrl: "https://customer-cc.cloudflarestream.com/l1/manifest/video.m3u8" });
  });
});
