"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { landingPath } from "@/lib/landing-route";

type User = { roles?: string[]; role?: string; organizationId?: string | null; salesPointId?: string | null; mustChangePassword?: boolean };
type Organization = { id: string; name: string; publicCode?: string };
type Local = { id: string };

const Arrow = () => <span aria-hidden="true" className="text-xl text-cyan-300 transition-transform group-hover:translate-x-1">→</span>;

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [localCount, setLocalCount] = useState(0);

  useEffect(() => {
    const stored = localStorage.getItem("bingo_user");
    let current: User = {};
    if (stored) { try { current = JSON.parse(stored) as User; } catch { current = {}; } }
    setUser(current);
    const directPath = landingPath(current);
    if (directPath !== "/dashboard") { router.replace(directPath); return; }
    const role = current.roles?.[0] || current.role || "USUARIO";
    const platform = role === "INGENIERIA" || role === "SUPER_ADMIN";
    const token = localStorage.getItem("bingo_access_token");
    const headers = { Authorization: `Bearer ${token ?? ""}` };
    fetch(`http://localhost:3000/organizations${platform ? "" : "/mine"}`, { headers }).then((r) => r.ok ? r.json() : []).then((items: Organization[]) => {
      setOrganizations(items);
      if (!platform && items[0]) fetch(`http://localhost:3000/locals/organization/${items[0].id}`, { headers }).then((r) => r.ok ? r.json() : []).then((locals: Local[]) => {
        setLocalCount(locals.length);
        if (["LOCAL_ADMIN", "CAJERO_VENDEDOR", "VENTA_CAJA"].includes(role) && locals.length > 0) {
          const destination = role === "LOCAL_ADMIN" ? "" : "/ventas-caja";
          router.replace(`/organizations/${items[0].id}/locals/${locals[0].id}${destination}`);
        }
      });
    });
  }, [router]);

  const role = user?.roles?.[0] || user?.role || "USUARIO";
  const platform = role === "INGENIERIA" || role === "SUPER_ADMIN";
  const canManageUsers = ["INGENIERIA", "SUPER_ADMIN", "ORG_ADMIN"].includes(role);
  const logout = () => { localStorage.removeItem("bingo_access_token"); localStorage.removeItem("bingo_user"); router.push("/login"); };
  const organization = organizations[0];
  const cards = [
    canManageUsers && { href: `/users${!platform && organization ? `?organizationId=${organization.id}` : ""}`, eyebrow: "Personas", title: "Administrar usuarios", description: "Gestiona accesos y responsabilidades.", tone: "cyan" },
    platform && { href: "/organizations", eyebrow: "Estructura", title: "Administrar organizaciones", description: "Consulta y administra organizaciones de la plataforma.", tone: "violet" },
    !platform && organization && { href: `/organizations/${organization.id}`, eyebrow: "Operación", title: "Administración operativa", description: `${localCount} ${localCount === 1 ? "punto de venta disponible" : "puntos de venta disponibles"}.`, tone: "amber" },
    !platform && { href: "/reports", eyebrow: "Control", title: "Reportes", description: "Consulta resultados, actividad y auditoría.", tone: "emerald" },
  ].filter(Boolean) as Array<{ href: string; eyebrow: string; title: string; description: string; tone: string }>;

  return <main id="main-content" className="bingo-shell min-h-screen text-white">
    <header className="border-b border-white/10 bg-slate-950/35 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-5 px-5 py-5 sm:px-8">
        <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-300 font-black text-slate-950 shadow-[0_0_28px_rgba(88,214,232,.28)]">B</div><div><p className="text-[11px] font-bold uppercase tracking-[0.28em] text-cyan-300">BINGO-WEB</p><h1 className="mt-0.5 text-sm font-semibold text-slate-200 sm:text-base">{platform ? "Panel de ingeniería" : organization?.name ?? "Panel de organización"}</h1></div></div>
        <div className="flex items-center gap-3"><span className="hidden rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 sm:inline-flex">{role}</span><button type="button" onClick={logout} className="rounded-lg border border-white/15 px-3.5 py-2 text-sm font-semibold text-slate-200 transition hover:border-cyan-300 hover:text-cyan-200">Salir</button></div>
      </div>
    </header>
    <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
      <section className="max-w-3xl"><p className="mb-4 inline-flex rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-cyan-200">Sesión activa · {role}</p><h2 className="text-4xl font-semibold tracking-[-0.04em] text-white sm:text-5xl">{platform ? "Control de la plataforma" : "Tu operación, en un solo lugar"}</h2><p className="mt-4 max-w-2xl text-base leading-7 text-slate-400">Accede a las herramientas disponibles para administrar, operar y revisar BINGO-WEB con claridad.</p></section>
      <section aria-label="Accesos principales" className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{cards.map((card) => <Link key={card.href} href={card.href} className="bingo-panel bingo-interactive group rounded-2xl p-6"><div className="flex items-start justify-between gap-4"><span className={`text-xs font-bold uppercase tracking-[0.18em] ${card.tone === "amber" ? "text-amber-300" : card.tone === "emerald" ? "text-emerald-300" : card.tone === "violet" ? "text-violet-300" : "text-cyan-300"}`}>{card.eyebrow}</span><Arrow /></div><h3 className="mt-8 text-xl font-semibold text-white">{card.title}</h3><p className="mt-2 max-w-xs text-sm leading-6 text-slate-400">{card.description}</p><span className="mt-6 block text-sm font-semibold text-slate-300 transition group-hover:text-cyan-200">Abrir módulo</span></Link>)}</section>
    </div>
  </main>;
}
