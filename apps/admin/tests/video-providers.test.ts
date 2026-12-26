import { describe, expect, it } from "vitest";
import { MuxProvider, FakeVideoProvider, noVideoProvider, videoProviderFromEnv, VideoProviderError } from "@/lib/video-providers";

describe("fournisseurs vidéo (architecture Lot 9B)", () => {
  it("sans configuration : fonction désactivée, erreur claire", async () => {
    expect(videoProviderFromEnv({}).name).toBe("none");
    expect(videoProviderFromEnv({ MUX_TOKEN_ID: "a" }).name).toBe("none");   // configuration incomplète
    await expect(noVideoProvider.createDirectUpload({ maxDurationSec: 60, title: "x" })).rejects.toMatchObject({ code: "not_configured" });
    expect(videoProviderFromEnv({ MUX_TOKEN_ID: "a", MUX_TOKEN_SECRET: "b" }).name).toBe("mux");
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
  it("Mux (faux fetch) : forme des requêtes, identification, adresses HLS, erreurs", async () => {
    const calls: { url: string; method: string; auth: string; body: Record<string, unknown> | null }[] = [];
    const answer = (data: unknown, status = 200) => async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      calls.push({ url, method: init?.method ?? "GET", auth: init?.headers?.authorization ?? "", body: init?.body ? JSON.parse(init.body) : null });
      return { ok: status < 400, status, json: async () => ({ data }) };
    };
    const cfg = { tokenId: "id", tokenSecret: "SECRET", church: "eg-a" };
    const stream = { id: "l1", stream_key: "k", playback_ids: [{ id: "pb", policy: "public" }] };
    const live = await new MuxProvider(cfg, answer(stream)).createLiveInput({ title: "Messe" });
    expect(live).toEqual({ uid: "l1", streamKey: "k", rtmpsUrl: "rtmps://global-live.mux.com:443/app", hlsUrl: "https://stream.mux.com/pb.m3u8" });
    expect(calls[0]).toMatchObject({ url: "https://api.mux.com/video/v1/live-streams", method: "POST", auth: "Basic " + Buffer.from("id:SECRET").toString("base64") });
    expect(calls[0]!.body).toMatchObject({ playback_policies: ["public"], new_asset_settings: { passthrough: "jctv-live:eg-a", video_quality: "plus" }, reconnect_window: 60 });
    expect(calls[0]!.body).not.toHaveProperty("test");
    await new MuxProvider({ ...cfg, test: true }, answer(stream)).createLiveInput({ title: "Essai" });
    expect(calls[1]!.body).toMatchObject({ test: true });
    await new MuxProvider(cfg, answer(undefined, 204)).deleteLiveInput("l1");
    expect(calls[2]).toMatchObject({ url: "https://api.mux.com/video/v1/live-streams/l1", method: "DELETE" });
    await expect(new MuxProvider(cfg, answer({}, 404)).getLiveInput("zz")).rejects.toMatchObject({ code: "not_found" });
    await expect(new MuxProvider(cfg, answer({}, 500)).deleteLiveInput("zz")).rejects.toMatchObject({ code: "provider_error" });
    await expect(new MuxProvider(cfg, answer({ id: "x", stream_key: "k" })).getLiveInput("x")).rejects.toMatchObject({ code: "provider_error" });
  });
  it("Mux : le nettoyage ne supprime que les vieux enregistrements de cette église", async () => {
    const deleted: string[] = [];
    const assets = [
      { id: "vieux", passthrough: "jctv-live:eg-a", created_at: "1000" },
      { id: "recent", passthrough: "jctv-live:eg-a", created_at: String(Math.floor(Date.now() / 1000)) },
      { id: "autre-eglise", passthrough: "jctv-live:eg-b", created_at: "1000" },
      { id: "autre-video", created_at: "1000" },
    ];
    const p = new MuxProvider({ tokenId: "i", tokenSecret: "s", church: "eg-a" }, async (url, init) => {
      if (init?.method === "DELETE") { deleted.push(url.split("/").pop()!); return { ok: true, status: 204, json: async () => ({}) }; }
      return { ok: true, status: 200, json: async () => ({ data: assets }) };
    });
    expect(await p.purgeRecordings(new Date(Date.now() - 86400_000))).toBe(1);
    expect(deleted).toEqual(["vieux"]);
  });
});
