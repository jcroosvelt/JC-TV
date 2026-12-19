/** Reconnaît un lien YouTube (watch, youtu.be, live, embed, shorts) et renvoie l'identifiant de vidéo, sinon null. */
const ID = /^[A-Za-z0-9_-]{11}$/;
export function youtubeId(input: string): string | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (h === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (h === "youtube.com" || h === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else { const m = /^\/(?:live|embed|shorts|v)\/([^/?#]+)/.exec(u.pathname); id = m?.[1] ?? null; }
  } else return null;
  return id && ID.test(id) ? id : null;
}
export const isYoutubeHost = (input: string) => {
  try { const h = new URL(input.trim()).hostname.toLowerCase().replace(/^(www|m|music)\./, ""); return ["youtu.be", "youtube.com", "youtube-nocookie.com"].includes(h); } catch { return false; }
};
/** Adresse canonique stockée en base. */
export const youtubeUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
