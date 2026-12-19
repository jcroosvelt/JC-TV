"use client";
import { useEffect, useState } from "react";
import { api } from "../ui";

/** Nouveau mot de passe avec le lien remis par l'administrateur : le jeton est dans le fragment (#), jamais envoyé aux journaux du serveur. */
export default function Reinitialiser() {
  const [token, setToken] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""); const [done, setDone] = useState(false);
  useEffect(() => { setToken(new URLSearchParams(location.hash.slice(1)).get("token") ?? ""); }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    if (pw !== pw2) return setErr("Les deux mots de passe ne sont pas identiques.");
    try { await api("/api/auth/reset", { method: "POST", body: JSON.stringify({ token, password: pw }) }); setDone(true); }
    catch (x) { setErr((x as Error).message); }
  }
  if (done) return <main className="auth"><h1>Mot de passe modifié</h1><p>Vous pouvez maintenant vous reconnecter dans l&apos;application avec votre nouveau mot de passe, ou sur le <a href="/login">tableau de bord</a>.</p></main>;
  if (!token) return <main className="auth"><h1>Nouveau mot de passe</h1><p>Lien incomplet. Utilisez le lien complet que l&apos;administrateur de l&apos;église vous a envoyé.</p></main>;
  return (
    <main className="auth">
      <img className="logo logo-lg" src="/logo.jpg" alt="Saint Jude" width={84} height={84} />
      <h1>Nouveau mot de passe</h1>
      <form onSubmit={submit} className="card">
        <label>Nouveau mot de passe (8 caractères minimum)<input type="password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" /></label>
        <label>Confirmer le mot de passe<input type="password" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" /></label>
        {err && <div role="alert" className="alert alert-err">{err}</div>}
        <button className="btn" type="submit">Enregistrer</button>
      </form>
    </main>
  );
}
