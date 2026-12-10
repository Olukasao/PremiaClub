import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PremiaClub — Sandbox privado", template: "%s · PremiaClub Sandbox" },
  description: "Ambiente privado de desenvolvimento. Sem validade comercial.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#080A10", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <div className="sandbox-bar" role="note"><strong>Sandbox privado</strong><span>Sem validade comercial. Dados e valores fictícios.</span></div>
        {children}
      </body>
    </html>
  );
}
