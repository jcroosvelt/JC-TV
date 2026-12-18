import "./globals.css";
export const metadata = { title: "JC-TV — Administration", icons: { icon: "/favicon.png" } };
export const viewport = { width: "device-width", initialScale: 1 };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="fr"><body>{children}</body></html>);
}
