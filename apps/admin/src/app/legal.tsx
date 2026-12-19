import type { ReactNode } from "react";
import { publicConfig } from "@/lib/settings";
import { currentChurchId } from "@/lib/http";

export const UPDATED = "19 décembre 2026";

export async function churchInfo() {
  try {
    const c = await publicConfig(await currentChurchId());
    const contact = (c.contact ?? {}) as { email?: string; phone?: string; address?: string };
    return { name: c.name as string, email: contact.email, phone: contact.phone, address: contact.address };
  } catch { return { name: "l’église", email: undefined, phone: undefined, address: undefined }; }
}

export function Contact({ i }: { i: Awaited<ReturnType<typeof churchInfo>> }) {
  const parts = [i.email && `e-mail : ${i.email}`, i.phone && `téléphone : ${i.phone}`, i.address && `adresse : ${i.address}`].filter(Boolean);
  return <p>{parts.length ? `Contact de ${i.name} — ${parts.join(" ; ")}.` : `Adressez-vous directement à ${i.name}, par l’application (Profil) ou auprès de l’équipe paroissiale.`}</p>;
}

export function Page({ title, children, name }: { title: string; children: ReactNode; name: string }) {
  return (
    <main className="auth" style={{ maxWidth: 760, textAlign: "left" }}>
      <img className="logo logo-lg" src="/logo.jpg" alt="" width={84} height={84} />
      <h1>{title}</h1>
      <p className="muted">{name} — dernière mise à jour : {UPDATED}</p>
      <div className="card" style={{ lineHeight: 1.6 }}>{children}</div>
    </main>
  );
}
