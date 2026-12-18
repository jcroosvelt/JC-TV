"use client";
import { useEffect, useState } from "react";
import { api, css } from "../ui";

/** Activation d'un compte par invitation : le lien contient le jeton dans le fragment (#), jamais envoyé aux journaux du serveur. */
export default function Invitation() {
  const [token, setToken] = useState(""); const [name, setName] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""); const [done, setDone] = useState(false);
  useEffect(() => { setToken(new URLSearchParams(location.hash.slice(1)).get("token") ?? ""); }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    if (pw !== pw2) return setErr("Les deux mots de passe ne sont pas identiques.");
    try { await api("/api/invitations/accept", { method: "POST", body: JSON.stringify({ token, displayName: name, password: pw }) }); setDone(true); }
    catch (x) { setErr((x as Error).message); }
  }
  if (done) return <main style={{ ...css.page, maxWidth: 420 }}><h1>Compte activé</h1><p>Vous pouvez maintenant vous <a href="/login">connecter</a>.</p></main>;
  if (!token) return <main style={{ ...css.page, maxWidth: 420 }}><h1>Invitation</h1><p>Lien d'invitation incomplet. Utilisez le lien complet qui vous a été remis.</p></main>;
  return (
    <main style={{ ...css.page, maxWidth: 420 }}>
      <h1>Activer mon compte</h1>
      <form onSubmit={submit} style={css.card}>
        <label>Votre nom<input style={css.input} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></label>
        <label>Mot de passe (10 caractères minimum)<input style={css.input} type="password" minLength={10} value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" /></label>
        <label>Confirmer le mot de passe<input style={css.input} type="password" minLength={10} value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" /></label>
        {err && <div role="alert" style={css.err}>{err}</div>}
        <button style={css.btn} type="submit">Activer</button>
      </form>
    </main>
  );
}
