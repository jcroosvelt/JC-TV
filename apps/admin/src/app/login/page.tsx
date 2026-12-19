"use client";
import { useState } from "react";
import { api, css } from "../ui";

export default function Login() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [err, setErr] = useState(""); const [info, setInfo] = useState("");
  async function forgot() {
    setErr(""); setInfo("");
    if (!email.trim()) return setErr("Saisissez d'abord votre adresse e-mail.");
    try { await api("/api/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }); setInfo("Demande transmise à l'administrateur de l'église. Il vous enverra un lien pour choisir un nouveau mot de passe."); }
    catch (x) { setErr((x as Error).message); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    try { await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }); location.href = "/dashboard"; }
    catch (x) { setErr((x as Error).message); }
  }
  return (
    <main className="auth">
      <img className="logo logo-lg" src="/logo.jpg" alt="Saint Jude" width={84} height={84} />
      <h1>Connexion</h1>
      <form onSubmit={submit} className="card">
        <label>Adresse e-mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Mot de passe<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {err && <div role="alert" className="alert alert-err">{err}</div>}
        {info && <div role="status" className="alert">{info}</div>}
        <button className="btn" type="submit">Se connecter</button>
        <button className="btn btn-ghost" type="button" onClick={() => void forgot()}>Mot de passe oublié ?</button>
      </form>
    </main>
  );
}
