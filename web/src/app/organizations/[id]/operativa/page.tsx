"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

export default function OperativaPage() {
  const params = useParams<{ id: string }>();
  const [organizationName, setOrganizationName] = useState("");
  useEffect(() => {
    const token = localStorage.getItem("bingo_access_token");
    fetch("http://localhost:3000/organizations", { headers: { Authorization: `Bearer ${token ?? ""}` } })
      .then((response) => response.ok ? response.json() : [])
      .then((items: { id: string; name: string }[]) => {
        const current = items.find((item) => item.id === params.id);
        if (current) {
          setOrganizationName(current.name);
          localStorage.setItem("bingo_active_organization_name", current.name);
        }
      });
  }, [params.id]);
  const card = "rounded-2xl border border-slate-800 bg-slate-900 p-6 hover:border-cyan-400";
  return <main className="min-h-screen bg-slate-950 text-white"><header className="border-b border-slate-800 bg-slate-900/80"><div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5"><div><p className="text-lg font-bold text-white">{organizationName || "Organización"}</p><h1 className="mt-1 text-xl font-semibold">Administración operativa</h1></div><Link href={`/organizations/${params.id}`} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">Volver a la organización</Link></div></header><div className="mx-auto max-w-7xl px-6 py-10"><div className="grid max-w-3xl grid-cols-1 gap-4"><Link href={`/organizations/${params.id}/salas`} className={card}><h3 className="text-lg font-semibold text-cyan-300">Salas</h3><p className="mt-2 text-sm text-slate-400">Crear, editar y administrar las salas de la organización.</p></Link><Link href={`/organizations/${params.id}/administrar-jugadas`} className={card}><h3 className="text-lg font-semibold text-cyan-300">Administrar jugadas</h3><p className="mt-2 text-sm text-slate-400">Crear y administrar las jugadas de la organización.</p></Link></div></div></main>;
}
