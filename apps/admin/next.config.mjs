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

/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "Content-Security-Policy", value: csp },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    ] }];
  },
};
