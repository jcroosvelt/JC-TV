const prod = process.env.NODE_ENV === "production";
/**
 * En-têtes de sécurité. La politique de contenu (CSP) garde 'unsafe-inline' pour les scripts et styles : Next.js injecte des scripts
 * en ligne, et une CSP à nonce impose un rendu dynamique sur toutes les pages (voir docs/SECURITY.md). Tout le reste est fermé :
 * pas de cadre, pas d'objet, pas de connexion sortante du navigateur hors de ce serveur, images et médias en https seulement.
 * Le jour où le tableau de bord émettra la caméra (Lot 9B), connect-src devra autoriser l'hôte du fournisseur de diffusion.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${prod ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "media-src 'self' https: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${prod ? "" : " ws: wss:"}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

/**
 * Application web (PWA, dossier public/app) : Flutter Web a besoin de WebAssembly (CanvasKit), de scripts en ligne, de ressources « blob: »
 * et du lecteur YouTube intégré (cadre https://www.youtube.com). Cette politique ne s'applique qu'à /app et /pwa ; le reste garde la CSP stricte.
 */
const appCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' https: blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");
const common = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  async rewrites() {
    return { beforeFiles: [{ source: "/app", destination: "/pwa/index" }, { source: "/app/index.html", destination: "/pwa/index" }], afterFiles: [], fallback: [] };
  },
  async headers() {
    return [
      { source: "/((?!app(?:/|$)|pwa(?:/|$)).*)", headers: [
        ...common,
        { key: "Content-Security-Policy", value: csp },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      ] },
      { source: "/app/:path*", headers: [...common, { key: "Content-Security-Policy", value: appCsp }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" }] },
      { source: "/app", headers: [...common, { key: "Content-Security-Policy", value: appCsp }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" }] },
      { source: "/pwa/:path*", headers: [...common, { key: "Content-Security-Policy", value: appCsp }] },
    ];
  },
};
