"use client";
import { useState } from "react";
import { api, css } from "../ui";

export default function Login() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [err, setErr] = useState("");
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
        <button className="btn" type="submit">Se connecter</button>
      </form>
    </main>
  );
}
