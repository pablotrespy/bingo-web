"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SyntheticEvent } from "react";

type Local = { id: string };

export default function AdministrarJugadasPage() {
  const { id } = useParams<{ id: string }>();
  const [organizationName, setOrganizationName] = useState("");
  const [role, setRole] = useState("USUARIO");
  const [localId, setLocalId] = useState("");
  const [tab, setTab] = useState<"crear" | "lista">("crear");

  useEffect(() => {
    const storedUser = localStorage.getItem("bingo_user");
    if (storedUser) {
      try {
        const user = JSON.parse(storedUser);
        setRole(user.roles?.[0] || user.role || "USUARIO");
      } catch {}
    }

    const token = localStorage.getItem("bingo_access_token");
    const headers = { Authorization: `Bearer ${token ?? ""}` };
    fetch(`http://localhost:3000/locals/organization/${id}`, { headers })
      .then((response) => (response.ok ? response.json() : []))
      .then((locals: Local[]) => setLocalId(locals[0]?.id ?? ""));
    fetch("http://localhost:3000/organizations", { headers })
      .then((response) => (response.ok ? response.json() : []))
      .then((items: { id: string; name: string }[]) => {
        const current = items.find((item) => item.id === id);
        if (current) {
          setOrganizationName(current.name);
          localStorage.setItem("bingo_active_organization_name", current.name);
        }
      });
  }, [id]);

  useEffect(() => {
    const handleCreated = (event: MessageEvent) => {
      if (event.data?.type === "bingo-created" && event.data?.target === "lista-jugadas") {
        setTab("lista");
      }
    };
    window.addEventListener("message", handleCreated);
    return () => window.removeEventListener("message", handleCreated);
  }, []);

  const createHref = `/organizations/${id}/creacion-bingo`;
  const href = tab === "lista"
    ? `/organizations/${id}/locals/virtual/lista-jugadas?organization=1`
    : createHref;

  const onLoad = (event: SyntheticEvent<HTMLIFrameElement>) => {
    const framePath = event.currentTarget.contentWindow?.location.pathname ?? "";
    if (framePath.includes("/lista-jugadas") && tab !== "lista") {
      setTab("lista");
      return;
    }
    const document = event.currentTarget.contentDocument;
    if (!document?.body) return;

    const clean = () => {
      let currentRole = role;
      try {
        const stored = JSON.parse(localStorage.getItem("bingo_user") ?? "{}");
        currentRole = stored.roles?.[0] || stored.role || role;
      } catch {}
      document.querySelectorAll("span, a, button").forEach((element) => {
        const text = element.textContent?.trim() ?? "";
        if (text === currentRole || text === "Salir") element.remove();
      });
      document.querySelectorAll("nav").forEach((element) => element.remove());
      if (tab === "lista") {
        document.querySelectorAll("a, button").forEach((element) => {
          const text = element.textContent?.trim() ?? "";
          if (text === "Crear bingo" || text.includes("Volver a")) {
            element.remove();
          }
        });
      } else {
        document.querySelectorAll("a").forEach((element) => {
          const text = element.textContent?.trim() ?? "";
          if (text.includes("Volver a la organización") || text.includes("Volver al local")) {
            element.remove();
          }
        });
      }
    };

    clean();
    const observer = new MutationObserver(clean);
    observer.observe(document.body, { childList: true, subtree: true });
    window.setTimeout(() => observer.disconnect(), 15000);
  };

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-[1600px]">
        <div className="mb-4">
          <p className="text-lg font-bold text-white">{organizationName || "Organización"}</p>
        </div>
        <div className="mb-4 flex items-center justify-between">
          <Link href={`/organizations/${id}/operativa`} className="text-sm text-cyan-300">
            ← Volver a Administración operativa
          </Link>
          <Link href={`/organizations/${id}`} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">
            Volver a la organización
          </Link>
        </div>

        <nav className="flex flex-wrap gap-2 border-b border-slate-700 pb-3">
          <button onClick={() => setTab("crear")} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "crear" ? "bg-cyan-400 text-slate-950" : "border border-slate-700 text-slate-400"}`}>
            Crear bingo
          </button>
          <button onClick={() => setTab("lista")} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "lista" ? "bg-cyan-400 text-slate-950" : "border border-slate-700 text-slate-400"}`}>
            Lista de jugadas
          </button>
          <button disabled className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-500">Configurar jugadas</button>
          <button disabled className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-500">Crear plantilla</button>
          <button disabled className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-500">Crear tipo de jugadas</button>
        </nav>

        <iframe
          key={href}
          title={tab === "lista" ? "Lista de jugadas" : "Formulario crear bingo"}
          src={href}
          onLoad={onLoad}
          className="mt-4 h-[900px] w-full rounded-2xl border border-slate-800 bg-slate-950"
        />
      </div>
    </main>
  );
}
