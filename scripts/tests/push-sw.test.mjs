import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Le service worker de l'application web est exécuté ici avec un faux environnement de navigateur (aucun réseau).
function load() {
  const handlers = {}, shown = [], opened = [], focused = [];
  let windows = [];
  const self = {
    addEventListener: (t, f) => { handlers[t] = f; },
    skipWaiting: () => {}, clients: { claim: () => {}, matchAll: async () => windows, openWindow: async (u) => { opened.push(u); } },
    registration: { showNotification: async (title, opts) => { shown.push({ title, opts }); } },
  };
  vm.runInNewContext(readFileSync(new URL("../../apps/mobile/web/push-sw.js", import.meta.url), "utf8"), { self, URL, String });
  const fire = async (type, ev) => { const p = []; handlers[type]({ ...ev, waitUntil: (x) => p.push(x) }); await Promise.all(p); };
  return { fire, shown, opened, focused, setWindows: (w) => { windows = w; } };
}

test("une notification push est toujours affichée, avec le texte public de la campagne", async () => {
  const sw = load();
  await sw.fire("push", { data: { json: () => ({ title: "Messe de minuit", body: "Ce soir à 22 h.", data: { category: "events", campaignId: "c1" } }) } });
  assert.equal(sw.shown.length, 1);
  assert.equal(sw.shown[0].title, "Messe de minuit");
  assert.equal(sw.shown[0].opts.body, "Ce soir à 22 h.");
  assert.equal(sw.shown[0].opts.tag, "c1");
  assert.equal(sw.shown[0].opts.icon, "/icon-192.png");
});

test("charge illisible ou absente : une notification s'affiche quand même (Safari retire l'abonnement sinon) ; textes bornés", async () => {
  const sw = load();
  await sw.fire("push", { data: { json: () => { throw new Error("pas du JSON"); } } });
  await sw.fire("push", { data: null });
  await sw.fire("push", { data: { json: () => ({ title: "T".repeat(500), body: "B".repeat(2000) }) } });
  assert.equal(sw.shown.length, 3);
  assert.equal(sw.shown[0].title, "Notification");
  assert.equal(sw.shown[2].title.length, 100);
  assert.equal(sw.shown[2].opts.body.length, 300);
});

test("toucher la notification ramène l'application au premier plan, ou l'ouvre", async () => {
  const sw = load();
  const closed = [];
  let focused = 0;
  sw.setWindows([{ url: "https://eglise.example/app/", focus: async () => { focused++; } }]);
  await sw.fire("notificationclick", { notification: { close: () => closed.push(1) } });
  assert.equal(focused, 1); assert.equal(sw.opened.length, 0); assert.equal(closed.length, 1);
  sw.setWindows([{ url: "https://eglise.example/dashboard", focus: async () => { focused++; } }]);
  await sw.fire("notificationclick", { notification: { close: () => {} } });
  assert.deepEqual(sw.opened, ["/app/"]); assert.equal(focused, 1);
});
