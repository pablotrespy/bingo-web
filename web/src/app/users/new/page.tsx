"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";

export default function NewOrgAdminPage() {
  const [organizations, setOrganizations] = useState<Array<{ id: string; publicCode?: string; name: string }>>([]);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [isOrgAdmin, setIsOrgAdmin] = useState(false);
  const [isOperaAdmin, setIsOperaAdmin] = useState(false);
  const [selectedRole, setSelectedRole] = useState("OPERA_ADMIN");
  const [organizationId, setOrganizationId] = useState("");
  const [selectedOrganizationId, setSelectedOrganizationId] = useState("");
  const [salesPoints, setSalesPoints] = useState<Array<{ id: string; publicCode?: string; name?: string | null }>>([]);
  const [salesPointId, setSalesPointId] = useState("");
  const [showSalesPointModal, setShowSalesPointModal] = useState(false);
  const [newPoint, setNewPoint] = useState({ name: "", phone: "", email: "", address: "", postalCode: "" });
  const [pointMessage, setPointMessage] = useState("");
  const [message, setMessage] = useState("");
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [showCreatePointForm, setShowCreatePointForm] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const autoEmail = (name: string) => {
    const first = name.trim().split(/\s+/)[0] ?? "";
    const clean = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return clean ? `${clean}@gmail.com` : "";
  };
  const onNameChange = (value: string) => {
    const prevAuto = autoEmail(fullName);
    const nextAuto = autoEmail(value);
    setFullName(value);
    setEmail((prev) => (prev === "" || prev === prevAuto ? nextAuto : prev));
  };
  const roleOptions = ["OPERA_ADMIN", "VENTA_CAJA", "LOCAL_ADMIN"];
  const effectiveOrganizationId = organizationId || selectedOrganizationId;
  useEffect(() => { const token = window.localStorage.getItem("bingo_access_token"); setOrganizationId(new URLSearchParams(window.location.search).get("organizationId") ?? ""); const storedUser = window.localStorage.getItem("bingo_user"); if (storedUser) { try { const user = JSON.parse(storedUser); const roles = Array.isArray(user.roles) ? user.roles.map((role: string | { code?: string }) => typeof role === "string" ? role : role.code) : []; const platform = roles.includes("INGENIERIA") || roles.includes("SUPER_ADMIN"); const orgAdmin = roles.includes("ORG_ADMIN"); const operaAdmin = roles.includes("OPERA_ADMIN"); if (!platform && !orgAdmin && !operaAdmin) { window.location.replace("/dashboard"); return; } setIsPlatformAdmin(platform); setIsOrgAdmin(orgAdmin); setIsOperaAdmin(operaAdmin); if (!operaAdmin && (platform || orgAdmin)) setSelectedRole("ORG_ADMIN"); } catch { window.location.replace("/dashboard"); return; } } fetch("http://localhost:3000/organizations", { headers: { Authorization: `Bearer ${token ?? ""}` } }).then((r) => r.ok ? r.json() : []).then(setOrganizations); }, []);
  useEffect(() => { if (!effectiveOrganizationId) return; const token = window.localStorage.getItem("bingo_access_token"); setLoadingPoints(true); fetch(`http://localhost:3000/sales-points/organization/${effectiveOrganizationId}`, { headers: { Authorization: `Bearer ${token ?? ""}` } }).then((r) => r.ok ? r.json() : []).then(setSalesPoints).finally(() => setLoadingPoints(false)); }, [effectiveOrganizationId]);
  async function createPoint() {
    const token = window.localStorage.getItem("bingo_access_token");
    const response = await fetch("http://localhost:3000/sales-points", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }, body: JSON.stringify({ organizationId: effectiveOrganizationId, ...newPoint }) });
    const data = await response.json();
    if (!response.ok) { setPointMessage(data.message ?? "No fue posible crear el punto de venta"); return; }
    setSalesPoints((items) => [...items, data]);
    setSalesPointId(data.id);
    setNewPoint({ name: "", phone: "", email: "", address: "", postalCode: "" });
    setPointMessage("");
    setShowSalesPointModal(false);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setMessage("");
    if (data.get("roleCode") === "VENTA_CAJA" && !salesPointId) { setMessage("Debe vincular el usuario a un punto de venta"); return; }
    const token = window.localStorage.getItem("bingo_access_token");
    const response = await fetch("http://localhost:3000/users", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }, body: JSON.stringify({ fullName: data.get("fullName"), identification: data.get("identification"), email: data.get("email"), organizationId: data.get("organizationId") || undefined, roleCode: data.get("roleCode"), salesPointId: salesPointId || undefined }) });
    const result = await response.json();
    window.alert(response.ok ? `Usuario creado. Contraseña inicial: ${result.temporaryPassword}` : (result.message ?? "No fue posible crear el usuario"));
    if (response.ok) window.location.href = `/users${data.get("organizationId") ? `?organizationId=${data.get("organizationId")}` : ""}`;
  }
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <header className="border-b border-slate-800 bg-slate-900/80">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <div><p className="text-xs font-semibold uppercase tracking-[0.25em] text-cyan-400">BINGO-WEB</p><h1 className="mt-1 text-xl font-semibold">Nuevo usuario</h1></div>
          <Link className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:border-cyan-400 hover:text-cyan-300" href={`/users${organizationId ? `?organizationId=${organizationId}` : ""}`}>Volver</Link>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-6 py-10">
        <form onSubmit={submit} className="rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
          <h2 className="text-2xl font-semibold">Datos del administrador</h2>
          <p className="mt-2 text-sm text-slate-400">Este usuario administrará una organización asignada.</p>
          <div className="mt-8 grid gap-5 sm:grid-cols-2">
            <label><span className="mb-2 block text-sm text-slate-300">Nombre completo <span className="text-slate-500">(opcional)</span></span><input name="fullName" value={fullName} onChange={(e) => onNameChange(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-cyan-400" placeholder="Nombre completo" /></label>
            <label><span className="mb-2 block text-sm text-slate-300">Cédula <span className="text-slate-500">(opcional)</span></span><input name="identification" inputMode="numeric" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-cyan-400" placeholder="Número de cédula" /></label>
            <label><span className="mb-2 block text-sm text-slate-300">Correo electrónico <span className="text-slate-500">(opcional)</span></span><input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-cyan-400" placeholder="correo@organizacion.com" /></label>
            <label><span className="mb-2 block text-sm text-slate-300">Teléfono <span className="text-slate-500">(opcional)</span></span><input type="tel" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-cyan-400" placeholder="Número de teléfono" /></label>
            {organizationId ? <input type="hidden" name="organizationId" value={organizationId} /> : <label><span className="mb-2 block text-sm text-slate-300">Organización <span className="text-slate-500">(opcional)</span></span><select name="organizationId" onChange={(event) => { setSelectedOrganizationId(event.target.value); setSalesPointId(""); }} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-cyan-400"><option value="">Seleccionar organización</option>{organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.publicCode ? `${organization.publicCode} — ` : ""}{organization.name}</option>)}</select></label>}
              <label><span className="mb-2 block text-sm text-slate-300">Rol</span><select name="roleCode" value={selectedRole} onChange={(event) => { const value = event.target.value; setSelectedRole(value); if (value === "VENTA_CAJA") { setPointMessage(""); setShowCreatePointForm(false); setShowSalesPointModal(true); } else { setSalesPointId(""); } }} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-cyan-400">{!isOperaAdmin && (isPlatformAdmin || isOrgAdmin) && <option>ORG_ADMIN</option>}{roleOptions.map((role) => <option key={role}>{role}</option>)}</select></label>
          </div>
          <p className="mt-5 text-xs text-slate-500">El usuario se creará activo. El estado podrá cambiarse desde el listado por un administrador autorizado.</p>
          {message && <p className="mt-4 text-sm text-rose-300">{message}</p>}
          <div className="mt-8 flex justify-end gap-3"><Link className="rounded-xl border border-slate-700 px-5 py-3 text-sm text-slate-300 hover:border-slate-500" href={`/users${organizationId ? `?organizationId=${organizationId}` : ""}`}>Cancelar</Link><button className="rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300" type="submit">Guardar usuario</button></div>
        </form>
      </div>
      {showSalesPointModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-cyan-400/40 bg-slate-950 p-6 text-white">
          <h2 className="text-xl font-semibold text-cyan-300">Vincular punto de venta</h2>
          {!effectiveOrganizationId ? <p className="mt-4 text-sm text-slate-400">Seleccione una organización primero.</p> : loadingPoints ? <p className="mt-4 text-sm text-slate-400">Cargando puntos de venta...</p> : salesPoints.length === 0 ? <p className="mt-4 text-sm text-slate-400">No hay puntos de venta creados en esta organización.</p> : <div className="mt-4 space-y-2">{salesPoints.map((point) => <button type="button" key={point.id} onClick={() => { setSalesPointId(point.id); setShowSalesPointModal(false); }} className={`block w-full rounded-lg border px-4 py-3 text-left ${salesPointId === point.id ? "border-cyan-400 bg-cyan-400/10" : "border-slate-700"}`}>{point.name ?? "Sin nombre"} <span className="font-mono text-xs text-cyan-300">{point.publicCode}</span></button>)}</div>}
          {!showCreatePointForm && <div className="mt-4"><button type="button" onClick={() => setShowCreatePointForm(true)} className="rounded-lg border border-cyan-400 px-4 py-2 text-sm font-semibold text-cyan-300 hover:bg-cyan-400/10">Crear PV</button></div>}
          {showCreatePointForm && <div className="mt-5 border-t border-slate-800 pt-5">
            <h3 className="text-sm font-semibold text-slate-300">Crear punto de venta</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-300">Nombre<input value={newPoint.name} onChange={(event) => setNewPoint({ ...newPoint, name: event.target.value })} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
              <label className="text-sm text-slate-300">Teléfono<input value={newPoint.phone} onChange={(event) => setNewPoint({ ...newPoint, phone: event.target.value })} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
              <label className="text-sm text-slate-300">Correo<input type="email" value={newPoint.email} onChange={(event) => setNewPoint({ ...newPoint, email: event.target.value })} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
              <label className="text-sm text-slate-300">Dirección<input value={newPoint.address} onChange={(event) => setNewPoint({ ...newPoint, address: event.target.value })} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
              <label className="text-sm text-slate-300">Código postal<input value={newPoint.postalCode} onChange={(event) => setNewPoint({ ...newPoint, postalCode: event.target.value })} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={createPoint} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950">Crear y vincular</button>
              <button type="button" onClick={() => setShowCreatePointForm(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300">Cancelar</button>
            </div>
          </div>}
          {pointMessage && <p className="mt-4 text-sm text-rose-300">{pointMessage}</p>}
          <div className="mt-6 flex justify-end"><button type="button" onClick={() => setShowSalesPointModal(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300">Cerrar</button></div>
        </div>
      </div>}
    </main>
  );
}
