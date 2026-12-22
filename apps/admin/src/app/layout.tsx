import "./globals.css";
export const metadata = { title: "JC-TV — Administration", icons: { icon: "/favicon.png", apple: "/icon-192.png" }, manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "JC-TV Admin", statusBarStyle: "default" as const } };
export const viewport = { width: "device-width", initialScale: 1, themeColor: "#4f46e5" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="fr"><body>{children}</body></html>);
}
