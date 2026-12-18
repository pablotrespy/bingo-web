"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

const API = "http://localhost:3000";
const roleCodes = (raw: string | null) => {
  if (!raw) return [];
  try {
    const user = JSON.parse(raw) as { roles?: Array<string | { code?: string }>; role?: string };
    const roles = Array.isArray(user.roles) ? user.roles : [];
    const codes = roles
      .map((role) => (typeof role === "string" ? role : role?.code))
      .filter((code): code is string => Boolean(code));
    if (!codes.length && user.role) codes.push(user.role);
    return codes;
  } catch {
    return [];
  }
};

export default function ReportsPage() {
  const [backHref, setBackHref] = useState("/dashboard");
  const [backLabel, setBackLabel] = useState("← Volver al panel");

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("organizationId");
    if (requested) {
      setBackHref(`/organizations/${requested}`);
      setBackLabel("← Volver a la organización");
      return;
    }
    const roles = roleCodes(localStorage.getItem("bingo_user"));
    if (roles.some((role) => ["INGENIERIA", "SUPER_ADMIN"].includes(role))) {
      setBackHref("/organizations");
      setBackLabel("← Volver a organizaciones");
      return;
    }
    fetch(`${API}/organizations/mine`, { headers: { Authorization: `Bearer ${localStorage.getItem("bingo_access_token") ?? ""}` } })
      .then((response) => (response.ok ? response.json() : []))
      .then((items: Array<{ id: string }>) => {
        if (items[0]) {
          setBackHref(`/organizations/${items[0].id}`);
          setBackLabel("← Volver a la organización");
        }
      })
      .catch(() => {});
  }, []);

  const options = [{ href: "/reports/center", eyebrow: "Información", title: "Centro de reportes", description: "Consultar y generar reportes." }, { href: "/reports/clients", eyebrow: "Personas", title: "Clientes usuarios", description: "Planilla de clientes registrados por organización." }, { href: "/audit", eyebrow: "Trazabilidad", title: "Auditoría", description: "Consultar trazabilidad y eventos." }];
  return <main id="main-content" className="bingo-shell min-h-screen p-5 text-white sm:p-8"><div className="mx-auto max-w-5xl"><div className="flex flex-wrap items-center justify-between gap-4"><Link href={backHref} className="rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-cyan-300 hover:text-cyan-200">{backLabel}</Link><span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-cyan-200">Reportes</span></div><section className="mt-12 max-w-2xl"><p className="text-sm font-bold uppercase tracking-[0.2em] text-cyan-300">Centro de control</p><h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">Información que ayuda a decidir</h1><p className="mt-4 text-base leading-7 text-slate-400">Selecciona una vista para consultar la operación con contexto y trazabilidad.</p></section><section aria-label="Opciones de reportes" className="mt-10 grid gap-4 md:grid-cols-3">{options.map((option) => <Link key={option.href} href={option.href} className="bingo-panel bingo-interactive group rounded-2xl p-6"><span className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-300">{option.eyebrow}</span><h2 className="mt-8 text-xl font-semibold text-white">{option.title}</h2><p className="mt-3 text-sm leading-6 text-slate-400">{option.description}</p><span className="mt-6 block text-sm font-semibold text-slate-300 transition group-hover:text-cyan-200">Abrir reporte <span aria-hidden="true">→</span></span></Link>)}</section></div></main>;
}
