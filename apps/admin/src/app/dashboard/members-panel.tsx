"use client";
import { useCallback, useEffect, useState } from "react";

type Member = { id: string; email: string; displayName: string; pseudo: string | null; status: "active" | "suspended" | "invited"; role: string; roleLabel: string; joinedAt: string; me: boolean };
type Role = { code: string; label: string; permissions: string[] };
type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;

/** Équipe et membres : recherche, changement de rôle, suspension. Le serveur refuse toute élévation de privilèges. */
export function MembersPanel({ api, run, mine }: { api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void>; mine: string[] }) {
  const [list, setList] = useState<Member[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [q, setQ] = useState("");
  const load = useCallback(async (search: string) => { setList(await api<Member[]>(`/api/admin/members?q=${encodeURIComponent(search)}`)); }, [api]);
  useEffect(() => { void api<Role[]>("/api/admin/roles").then(setRoles); }, [api]);
  useEffect(() => { const t = setTimeout(() => void load(q), 250); return () => clearTimeout(t); }, [q, load]);
  const allowed = (r: Role) => r.permissions.every((p) => mine.includes(p));
  const patch = (m: Member, body: object, ok: string) => run(async () => { await api(`/api/admin/members/${m.id}`, { method: "PATCH", body: JSON.stringify(body) }); await load(q); }, ok);
  const team = list.filter((m) => m.role !== "member").length;
  return (
    <section className="card">
      <h2>Équipe et membres ({list.length}{q ? " trouvés" : ""})</h2>
      <p className="muted">Les fidèles s&apos;inscrivent eux-mêmes dans l&apos;app. Ici, vous leur donnez un rôle (prêtre, trésorier, modérateur…) ou vous suspendez un accès. Vous ne pouvez pas attribuer un rôle plus puissant que le vôtre ni modifier votre propre accès.{team > 0 && ` ${team} personne(s) ont un rôle dans l'équipe.`}</p>
      <input type="search" placeholder="Rechercher par nom, e-mail ou pseudo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un membre" />
      {list.length === 0 && <p>Aucun membre trouvé.</p>}
      {list.map((m) => (
        <div key={m.id} className="row">
          <strong>{m.displayName}</strong>{m.pseudo ? <span className="muted"> · pseudo {m.pseudo}</span> : null}{m.me ? <em> (vous)</em> : null}
          {m.status === "suspended" && <em> — accès suspendu</em>}
          <div className="muted">{m.email} · inscrit le {new Date(m.joinedAt).toLocaleDateString("fr-FR")}</div>
          {!m.me && (
            <div className="actions" style={{ alignItems: "center" }}>
              <label className="muted">Rôle{" "}
                <select style={{ width: "auto", marginBottom: 0 }} value={m.role} aria-label={`Rôle de ${m.displayName}`} onChange={(e) => void patch(m, { role: e.target.value }, "Rôle modifié.")}>
                  {roles.map((r) => <option key={r.code} value={r.code} disabled={!allowed(r) && r.code !== m.role}>{r.label}</option>)}
                </select>
              </label>
              <button className="btn btn-ghost btn-sm" onClick={() => {
                if (m.status === "suspended") void patch(m, { status: "active" }, "Accès rétabli.");
                else if (confirm(`Suspendre l'accès de ${m.displayName} ? Il sera déconnecté.`)) void patch(m, { status: "suspended" }, "Accès suspendu.");
              }}>{m.status === "suspended" ? "Rétablir l'accès" : "Suspendre"}</button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
