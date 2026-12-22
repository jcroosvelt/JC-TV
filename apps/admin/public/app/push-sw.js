/* Service worker de l'application web : reçoit les notifications (Web Push) et les affiche. Ne met RIEN en cache (pas de mode hors ligne :
 * voir docs/PWA.md). Servi à /app/push-sw.js, donc limité à /app/. Le contenu d'une notification est public (texte de la campagne). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { /* charge illisible : on affiche quand même une notification */ }
  const title = String(d.title || 'Notification').slice(0, 100);
  const tag = d.data && d.data.campaignId ? String(d.data.campaignId) : undefined;
  // Toujours afficher : Safari/iOS retire l'abonnement d'une application qui reçoit un push sans rien montrer.
  event.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || '').slice(0, 300), icon: '/icon-192.png', badge: '/favicon.png', tag, data: { url: '/app/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (new URL(c.url).pathname.startsWith('/app')) { await c.focus(); return; } }
    await self.clients.openWindow('/app/');
  })());
});
