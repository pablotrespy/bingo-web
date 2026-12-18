import type { Metadata } from "next";
import "./globals.css";
import SessionGuard from "./session-guard";

export const metadata: Metadata = {
  title: "BINGO-WEB",
  description: "Plataforma operativa para la administración y operación de bingo.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full flex flex-col"><a className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-cyan-300 focus:px-4 focus:py-3 focus:font-semibold focus:text-slate-950" href="#main-content">Saltar al contenido</a><SessionGuard />{children}</body>
    </html>
  );
}
