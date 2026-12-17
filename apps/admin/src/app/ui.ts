export const css = {
  page: { fontFamily: "system-ui, sans-serif", maxWidth: 860, margin: "0 auto", padding: 24, color: "#14213d" } as const,
  card: { border: "1px solid #dde3ee", borderRadius: 12, padding: 20, marginBottom: 20, background: "#fff" } as const,
  input: { width: "100%", padding: 10, border: "1px solid #b8c2d6", borderRadius: 8, marginBottom: 12, boxSizing: "border-box", font: "inherit" } as const,
  btn: { padding: "10px 18px", border: 0, borderRadius: 8, background: "#0b3d91", color: "#fff", font: "inherit", cursor: "pointer" } as const,
  btn2: { padding: "6px 12px", border: "1px solid #b8c2d6", borderRadius: 8, background: "#fff", font: "inherit", cursor: "pointer" } as const,
  err: { color: "#a4161a", marginBottom: 12 } as const,
};

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? "Erreur"), { status: r.status });
  return j as T;
}
