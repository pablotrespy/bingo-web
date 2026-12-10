"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Pagination from "@/components/Pagination";
import { useAutoPageSize } from "@/lib/use-auto-page-size";

type UserRow = {
  id: string;
  publicCode?: string;
  fullName: string;
  identification?: string;
  email: string;
  isActive: boolean;
  isProtected?: boolean;
  roleCode?: string;
  organizationName?: string;
};

const rowGrid = "grid grid-cols-[0.7fr_1.2fr_1.2fr_0.9fr_1.6fr_0.8fr_0.9fr_1fr] items-center gap-4 px-6";

export default function UsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [sessionUser, setSessionUser] = useState<{ id?: string; fullName?: string; email?: string; roles?: Array<string | { code?: string }> }>({});
  const [confirming, setConfirming] = useState<{ user: UserRow; next: boolean } | null>(null);
  const [busyId, setBusyId] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [page, setPage] = useState(1);
  const { ref: tableRef, pageSize } = useAutoPageSize<HTMLDivElement>({ total: users.length, rowSelector: "[data-row]" });
  useEffect(() => { const token = window.localStorage.getItem("bingo_access_token"); const storedUser = window.localStorage.getItem("bingo_user"); const orgId = new URLSearchParams(window.location.search).get("organizationId") ?? ""; setOrganizationId(orgId); if (storedUser) { try { setSessionUser(JSON.parse(storedUser)); } catch { setSessionUser({}); } } fetch(`http://localhost:3000/users${orgId ? `?organizationId=${encodeURIComponent(orgId)}` : ""}`, { headers: { Authorization: `Bearer ${token ?? ""}` } }).then((r) => r.ok ? r.json() : []).then(setUsers); }, []);
  const roleCodes = (sessionUser.roles ?? []).map((role) => typeof role === "string" ? role : role.code ?? "");
  const currentRole = roleCodes[0] || "USUARIO";
  const canCreateUsers = roleCodes.includes("INGENIERIA") || roleCodes.includes("SUPER_ADMIN") || roleCodes.includes("ORG_ADMIN") || roleCodes.includes("OPERA_ADMIN");
  const canManageStatus = roleCodes.includes("INGENIERIA") || roleCodes.includes("SUPER_ADMIN") || roleCodes.includes("ORG_ADMIN");
  const changeStatus = async () => {
    if (!confirming) return;
    const { user, next } = confirming;
    setBusyId(user.id);
    setStatusMessage("");
    const token = window.localStorage.getItem("bingo_access_token");
    const response = await fetch(`http://localhost:3000/users/${user.id}/status`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }, body: JSON.stringify({ isActive: next }) });
    const data = (await response.json().catch(() => ({}))) as { message?: string };
    setBusyId("");
    setConfirming(null);
    if (!response.ok) { setStatusMessage(data.message ?? "No fue posible actualizar el usuario"); return; }
    setUsers((items) => items.map((item) => item.id === user.id ? { ...item, isActive: next } : item));
    setStatusMessage(next ? "Usuario activado correctamente" : "Usuario desactivado correctamente");
  };
  const pageCount = Math.max(1, Math.ceil(users.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleUsers = users.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const rangeFrom = users.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeTo = Math.min(currentPage * pageSize, users.length);
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <header className="border-b border-slate-800 bg-slate-900/80">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-cyan-400">BINGO-WEB</p>
            <h1 className="mt-1 text-xl font-semibold">Usuarios de la organización</h1>
          </div>
          <div className="flex items-center gap-4"><span className="hidden text-sm text-cyan-300">{currentRole}</span><Link className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 transition hover:border-cyan-400 hover:text-cyan-300" href={organizationId ? `/organizations/${organizationId}` : "/dashboard"}>Volver a la organización</Link></div>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] px-6 py-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-sm text-cyan-300">Administración central</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">Usuarios de la organización</h2>
            <p className="mt-2 text-slate-400">Administración de usuarios y roles de la organización.</p>
          </div>
          {canCreateUsers && <Link className="rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300" href={`/users/new${organizationId ? `?organizationId=${organizationId}` : ""}`}>Crear usuario</Link>}
        </div>

        {statusMessage && <p className="mt-6 rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-4 py-3 text-sm text-cyan-200">{statusMessage}</p>}

        <section className="mt-8 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
          <div ref={tableRef} className="overflow-x-auto">
            <div className="min-w-[1100px]">
              <div data-header className={`${rowGrid} border-b border-slate-800 py-4 text-xs font-semibold uppercase tracking-wider text-slate-500`}>
                <span>ID</span><span>Nombre</span><span>Organización</span><span>C.C.</span><span>Usuario</span><span>Estado</span><span>Rol</span><span className="text-right">Acciones</span>
              </div>
              {users.length === 0 ? <div className="px-6 py-14 text-center text-sm text-slate-500">No hay usuarios registrados todavía.</div> : visibleUsers.map((user) => <div key={user.id} data-row className={`${rowGrid} border-b border-slate-800 py-5 text-sm`}><span className="font-mono text-sm font-semibold text-cyan-300">{user.publicCode ?? "—"}</span><span>{user.fullName}</span><span className="text-slate-300">{user.organizationName ?? "—"}</span><span>{user.identification ?? "—"}</span><span className="truncate" title={user.email}>{user.email}</span><span className={user.isActive ? "text-cyan-300" : "text-rose-300"}>{user.isActive ? "ACTIVO" : "INACTIVO"}</span><span className="text-xs text-slate-400">{user.roleCode ?? "—"}</span><span className="text-right">{canManageStatus && user.id !== sessionUser.id && !user.isProtected ? <button type="button" onClick={() => setConfirming({ user, next: !user.isActive })} disabled={busyId === user.id} className={`rounded-md border px-3 py-1 text-xs disabled:opacity-50 ${user.isActive ? "border-rose-400/50 bg-rose-400/10 text-rose-300 hover:bg-rose-400/20" : "border-cyan-400/50 bg-cyan-400/10 text-cyan-300 hover:bg-cyan-400/20"}`}>{busyId === user.id ? "Guardando..." : user.isActive ? "Desactivar" : "Activar"}</button> : <span className="text-xs text-slate-500">{user.isProtected ? "Protegido" : "—"}</span>}</span></div>)}
            </div>
          </div>
          {users.length > 0 && (
            <Pagination
              page={currentPage}
              pageCount={pageCount}
              from={rangeFrom}
              to={rangeTo}
              total={users.length}
              onPageChange={setPage}
              itemLabel="usuarios"
              className="px-6"
            />
          )}
        </section>
      </div>

      {confirming && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-950 p-6 text-white">
          <h2 className="text-lg font-semibold text-cyan-300">{confirming.next ? "Activar usuario" : "Desactivar usuario"}</h2>
          <p className="mt-3 text-sm text-slate-300">¿{confirming.next ? "Activar" : "Desactivar"} a <strong className="text-white">{confirming.user.fullName}</strong>?{!confirming.next && " Mientras esté inactivo no podrá iniciar sesión."}</p>
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={() => setConfirming(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300">Cancelar</button>
            <button type="button" onClick={changeStatus} disabled={busyId === confirming.user.id} className={`rounded-lg px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-60 ${confirming.next ? "bg-cyan-400 hover:bg-cyan-300" : "bg-rose-400 hover:bg-rose-300"}`}>{busyId === confirming.user.id ? "Guardando..." : confirming.next ? "Activar" : "Desactivar"}</button>
          </div>
        </div>
      </div>}
    </main>
  );
}
