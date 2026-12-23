/* Pont entre l'application Flutter (web) et le navigateur : notifications (Web Push) et commandes média (écran de verrouillage).
 * Tout est facultatif : si le navigateur ne sait pas faire, les fonctions répondent « unsupported » ou ne font rien. */
(function () {
  'use strict';
  var SW_URL = '/app/push-sw.js', SCOPE = '/app/';
  var ua = navigator.userAgent || '';
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function standalone() { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
  function capable() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function key(b64) {
    var p = '='.repeat((4 - (b64.length % 4)) % 4), s = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'));
    var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a;
  }
  async function registration() {
    return (await navigator.serviceWorker.getRegistration(SCOPE)) || navigator.serviceWorker.register(SW_URL, { scope: SCOPE });
  }

  var app = window.jcApp = {
    /** 'unsupported' | 'needs-install' (iPhone : à ajouter à l'écran d'accueil) | 'denied' | 'off' | 'on' */
    pushState: async function () {
      if (!capable()) return isIOS && !standalone() ? 'needs-install' : 'unsupported';
      if (Notification.permission === 'denied') return 'denied';
      if (Notification.permission !== 'granted') return 'off';
      var sub = await (await registration()).pushManager.getSubscription();
      return sub ? 'on' : 'off';
    },
    /** À appeler directement depuis un geste de l'utilisateur (iOS l'exige). Renvoie l'abonnement en JSON, ou null si refusé. */
    pushSubscribe: async function (publicKey) {
      var perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm !== 'granted') return null;
      var reg = await registration();
      await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      // Clé du serveur changée : l'ancien abonnement ne recevrait plus rien, on le refait.
      var used = sub && sub.options && sub.options.applicationServerKey;
      if (used && String(new Uint8Array(used)) !== String(key(publicKey))) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(publicKey) });
      return JSON.stringify(sub.toJSON());
    },
    pushUnsubscribe: async function () {
      var reg = await navigator.serviceWorker.getRegistration(SCOPE);
      var sub = reg && await reg.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
    },
    storeGet: function (k) { try { return localStorage.getItem('jc_' + k); } catch (_) { return null; } },
    storeSet: function (k, v) { try { if (v == null) localStorage.removeItem('jc_' + k); else localStorage.setItem('jc_' + k, v); } catch (_) { /* stockage refusé */ } },

    /** Radio : titre et état affichés sur l'écran de verrouillage et dans les commandes du navigateur. state : 'playing' | 'paused' | 'none'. */
    setMedia: function (title, artist, state) {
      var ms = navigator.mediaSession; if (!ms) return;
      if (state === 'none') { ms.metadata = null; ms.playbackState = 'none'; return; }
      try {
        ms.metadata = new MediaMetadata({ title: title, artist: artist, album: artist, artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] });
      } catch (_) { /* MediaMetadata indisponible */ }
      ms.playbackState = state;
    },
    mediaHandlers: function (play, pause, stop) {
      var ms = navigator.mediaSession; if (!ms) return;
      [['play', play], ['pause', pause], ['stop', stop]].forEach(function (h) { try { ms.setActionHandler(h[0], h[1]); } catch (_) { /* action non prise en charge */ } });
    },
  };
})();
