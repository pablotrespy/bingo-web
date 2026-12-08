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

  return <main className="min-h-screen bg-slate-950 p-8 text-white"><div className="mx-auto max-w-3xl"><div className="flex flex-wrap items-center justify-between gap-4"><Link href={backHref} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:border-cyan-400">{backLabel}</Link><span className="text-sm text-slate-400">Reportes</span></div><h1 className="mt-6 text-3xl font-semibold text-cyan-300">Reportes</h1><p className="mt-3 text-slate-400">Selecciona una opción para continuar.</p><section className="mt-8 grid gap-4 md:grid-cols-2"><Link href="/reports/center" className="rounded-2xl border border-slate-800 bg-slate-900 p-5 hover:border-cyan-400"><h2 className="text-lg font-semibold text-cyan-300">Centro de reportes</h2><p className="mt-2 text-sm text-slate-400">Consultar y generar reportes.</p></Link><Link href="/reports/clients" className="rounded-2xl border border-slate-800 bg-slate-900 p-5 hover:border-cyan-400"><h2 className="text-lg font-semibold text-cyan-300">Clientes Usuarios</h2><p className="mt-2 text-sm text-slate-400">Planilla de clientes registrados por organización.</p></Link><Link href="/audit" className="rounded-2xl border border-slate-800 bg-slate-900 p-5 hover:border-cyan-400"><h2 className="text-lg font-semibold text-cyan-300">Auditoría</h2><p className="mt-2 text-sm text-slate-400">Consultar trazabilidad y eventos.</p></Link></section></div></main>;
}
