/**
 * Découpe d'un fichier MP3 (MPEG-1 couche III, 32/44,1/48 kHz) aux limites de trames, pour la diffusion « liste de lecture ».
 * Fonctionne dans le navigateur et sous Node (tests). Ne décode rien : les octets de chaque trame sont repris tels quels.
 */
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const RATES = [44100, 48000, 32000];

export type Mp3Segment = { bytes: Uint8Array; samples: number; frames: number };
export type Mp3Split = { sampleRate: number; segments: Mp3Segment[]; totalSamples: number };

/** Longueur de la trame d'en-tête valide à l'offset o (0 si ce n'en est pas une). */
export function mp3FrameInfo(b: Uint8Array, o: number): { len: number; rate: number; mono: boolean } | null {
  if (o + 4 > b.length || b[o] !== 0xff || (b[o + 1]! & 0xfe) !== 0xfa) return null;      // sync + MPEG-1 + couche III
  const br = BITRATES[(b[o + 2]! >> 4) & 15] ?? 0;
  const rate = RATES[(b[o + 2]! >> 2) & 3];
  if (!br || !rate) return null;
  return { len: Math.floor((144 * br * 1000) / rate) + ((b[o + 2]! >> 1) & 1), rate, mono: ((b[o + 3]! >> 6) & 3) === 3 };
}

/** Saute l'étiquette ID3v2 de tête, s'il y en a une. */
function afterId3(b: Uint8Array): number {
  if (b.length > 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 10 + (((b[6]! & 127) << 21) | ((b[7]! & 127) << 14) | ((b[8]! & 127) << 7) | (b[9]! & 127));
  return 0;
}

/** Trame d'information « Xing / Info / VBRI » (silencieuse, ne contient pas de son) : à ne pas diffuser. */
function isInfoFrame(b: Uint8Array, o: number, mono: boolean): boolean {
  const at = o + 4 + (mono ? 17 : 32);
  const tag = String.fromCharCode(b[at] ?? 0, b[at + 1] ?? 0, b[at + 2] ?? 0, b[at + 3] ?? 0);
  const vbri = String.fromCharCode(b[o + 36] ?? 0, b[o + 37] ?? 0, b[o + 38] ?? 0, b[o + 39] ?? 0);
  return tag === "Xing" || tag === "Info" || vbri === "VBRI";
}

/**
 * Découpe en segments de ≤ maxMs et ≤ maxBytes. Renvoie null si le fichier n'est pas un MP3 exploitable
 * (autre format, fréquence 22/24 kHz, fichier vide…) : l'appelant propose alors une autre voie.
 */
export function splitMp3(b: Uint8Array, maxMs = 10_000, maxBytes = 180_000): Mp3Split | null {
  let o = afterId3(b);
  let rate = 0, frames = 0;
  const found: { off: number; len: number }[] = [];
  let guard = 0;
  while (o < b.length && guard++ < 50_000_000) {
    const f = mp3FrameInfo(b, o);
    // Une vraie trame est suivie d'une autre trame valide (ou de la fin du fichier) : évite les faux positifs dans les données.
    if (f && (rate === 0 || f.rate === rate) && (o + f.len === b.length || mp3FrameInfo(b, o + f.len) || o + f.len > b.length - 130)) {
      if (o + f.len > b.length) break;
      rate = f.rate;
      if (!(frames === 0 && isInfoFrame(b, o, f.mono))) found.push({ off: o, len: f.len });
      frames++; o += f.len;
    } else if (found.length === 0 && frames === 0 && o > 2_000_000) break;                // pas de trame trouvée dans les 2 premiers Mo : ce n'est pas un MP3
    else o++;
  }
  if (!rate || found.length < 40) return null;
  const segments: Mp3Segment[] = [];
  let start = 0, bytes = 0;
  const flush = (end: number) => {
    const n = end - start; if (n <= 0) return;
    const out = new Uint8Array(bytes); let p = 0;
    for (let i = start; i < end; i++) { out.set(b.subarray(found[i]!.off, found[i]!.off + found[i]!.len), p); p += found[i]!.len; }
    segments.push({ bytes: out, samples: n * 1152, frames: n });
    start = end; bytes = 0;
  };
  for (let i = 0; i < found.length; i++) {
    const wouldMs = ((i - start + 1) * 1152 * 1000) / rate;
    if (i > start && (wouldMs > maxMs || bytes + found[i]!.len > maxBytes)) flush(i);
    bytes += found[i]!.len;
  }
  // Reste très court (< 100 ms) : fondu dans le segment précédent s'il y en a un, sinon abandonné.
  const rest = found.length - start;
  if ((rest * 1152 * 1000) / rate < 100 && segments.length) {
    const last = segments[segments.length - 1]!; const extra = new Uint8Array(bytes);
    let p = 0; for (let i = start; i < found.length; i++) { extra.set(b.subarray(found[i]!.off, found[i]!.off + found[i]!.len), p); p += found[i]!.len; }
    const m = new Uint8Array(last.bytes.length + extra.length); m.set(last.bytes); m.set(extra, last.bytes.length);
    segments[segments.length - 1] = { bytes: m, samples: last.samples + rest * 1152, frames: last.frames + rest };
  } else flush(found.length);
  return { sampleRate: rate, segments, totalSamples: segments.reduce((a, s) => a + s.samples, 0) };
}
