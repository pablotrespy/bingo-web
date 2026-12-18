"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import Pagination from "@/components/Pagination";
import { useAutoPageSize } from "@/lib/use-auto-page-size";

type SalesPoint = {
  id: string;
  publicCode?: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  postalCode?: string | null;
  isActive?: boolean;
};

type Room = {
  id: string;
  publicCode?: string;
  name: string;
  organizationId?: string;
  localId?: string | null;
};

export default function OrganizationSalesPage() {
  const params = useParams<{ id: string }>();
  const [organizationName, setOrganizationName] = useState("");
  const [points, setPoints] = useState<SalesPoint[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [assignedRooms, setAssignedRooms] = useState<Record<string, string[]>>({});
  const [canAssign, setCanAssign] = useState(false);
  const [assigningPoint, setAssigningPoint] = useState<SalesPoint | null>(null);
  const [selectedRooms, setSelectedRooms] = useState<string[]>([]);
  const [assignMessage, setAssignMessage] = useState("");
  const [savingRooms, setSavingRooms] = useState(false);
  const [editingPoint, setEditingPoint] = useState<SalesPoint | null>(null);
  const [editForm, setEditForm] = useState({ name: "", phone: "", email: "", address: "", postalCode: "" });
  const [editMessage, setEditMessage] = useState("");
  const [savingPoint, setSavingPoint] = useState(false);
  const [toggleConfirm, setToggleConfirm] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [message, setMessage] = useState("");
  const [page, setPage] = useState(1);
  const { ref: tableRef, pageSize } = useAutoPageSize<HTMLDivElement>({ total: points.length });

  const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("bingo_access_token") ?? ""}` });

  const load = async () => {
    setOrganizationName(localStorage.getItem("bingo_active_organization_name") ?? "");
    const organizationResponse = await fetch("http://localhost:3000/organizations", { headers: authHeaders() });
    if (organizationResponse.ok) {
      const organizations = await organizationResponse.json();
      const current = organizations.find((item: { id: string; name: string }) => item.id === params.id);
      if (current) {
        setOrganizationName(current.name);
        localStorage.setItem("bingo_active_organization_name", current.name);
      }
    }
    const storedUser = localStorage.getItem("bingo_user");
    if (storedUser) {
      try {
        const user = JSON.parse(storedUser) as { roles?: Array<string | { code?: string }> };
        const roles = (user.roles ?? []).map((role) => typeof role === "string" ? role : role.code ?? "");
        setCanAssign(roles.some((role) => ["ORG_ADMIN", "OPERA_ADMIN", "INGENIERIA", "SUPER_ADMIN"].includes(role)));
      } catch { setCanAssign(false); }
    }
    const [pointsResponse, roomsResponse] = await Promise.all([
      fetch(`http://localhost:3000/sales-points/organization/${params.id}`, { headers: authHeaders() }),
      fetch(`http://localhost:3000/rooms/organization/${params.id}`, { headers: authHeaders() }),
    ]);
    if (roomsResponse.ok) setRooms(await roomsResponse.json());
    if (!pointsResponse.ok) return;
    const items: SalesPoint[] = await pointsResponse.json();
    setPoints(items);
    setAssignedRooms({});
  };

  useEffect(() => { load(); }, [params.id]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    const response = await fetch("http://localhost:3000/sales-points", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ organizationId: params.id, name, phone, email, address, postalCode }),
    });
    const data = await response.json();
    if (!response.ok) { setMessage(data.message ?? "No fue posible crear el punto de venta"); return; }
    setPoints((items) => [...items, data]);
    setName(""); setPhone(""); setEmail(""); setAddress(""); setPostalCode("");
    setShowForm(false);
    setMessage("Punto de venta creado correctamente");
  };

  const openAssign = async (point: SalesPoint) => {
    setAssigningPoint(point);
    setAssignMessage("");
    setSelectedRooms([]);
    if (rooms.length === 0) {
      const roomsResponse = await fetch(`http://localhost:3000/rooms/organization/${params.id}`, { headers: authHeaders() });
      if (roomsResponse.ok) setRooms(await roomsResponse.json());
    }
    try {
      const response = await fetch(`http://localhost:3000/sales-points/${point.id}/rooms`, { headers: authHeaders() });
      const pointRooms: Room[] = response.ok ? await response.json() : [];
      setSelectedRooms(pointRooms.map((r) => r.id));
      setAssignedRooms((prev) => ({ ...prev, [point.id]: pointRooms.map((r) => r.id) }));
    } catch {
      setSelectedRooms(assignedRooms[point.id] ?? []);
    }
  };

  const toggleRoom = (roomId: string) => {
    setSelectedRooms((current) => current.includes(roomId) ? current.filter((id) => id !== roomId) : [...current, roomId]);
  };

  const saveRooms = async () => {
    if (!assigningPoint) return;
    setSavingRooms(true);
    setAssignMessage("");
    const current = assignedRooms[assigningPoint.id] ?? [];
    const toAdd = selectedRooms.filter((roomId) => !current.includes(roomId));
    const toRemove = current.filter((roomId) => !selectedRooms.includes(roomId));
    try {
      for (const roomId of toAdd) {
        const response = await fetch(`http://localhost:3000/sales-points/${assigningPoint.id}/rooms`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ roomId }),
        });
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.message ?? "No fue posible asignar la sala");
        }
      }
      for (const roomId of toRemove) {
        const response = await fetch(`http://localhost:3000/sales-points/${assigningPoint.id}/rooms/${roomId}`, { method: "DELETE", headers: authHeaders() });
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.message ?? "No fue posible quitar la sala");
        }
      }
      setAssignedRooms((items) => ({ ...items, [assigningPoint.id]: [...selectedRooms] }));
      setAssigningPoint(null);
      setMessage("Salas asignadas correctamente");
    } catch (error) {
      setAssignMessage(error instanceof Error ? error.message : "No fue posible actualizar las salas");
    } finally {
      setSavingRooms(false);
    }
  };

  const openEdit = (point: SalesPoint) => {
    setEditingPoint(point);
    setEditForm({ name: point.name ?? "", phone: point.phone ?? "", email: point.email ?? "", address: point.address ?? "", postalCode: point.postalCode ?? "" });
    setEditMessage("");
    setToggleConfirm(false);
  };

  const applyPoint = (updated: SalesPoint) => {
    setPoints((items) => items.map((item) => item.id === updated.id ? updated : item));
    setEditingPoint(updated);
  };

  const saveEdit = async () => {
    if (!editingPoint) return;
    setSavingPoint(true);
    setEditMessage("");
    const response = await fetch(`http://localhost:3000/sales-points/${editingPoint.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(editForm),
    });
    const data = await response.json();
    setSavingPoint(false);
    if (!response.ok) { setEditMessage(data.message ?? "No fue posible guardar el punto de venta"); return; }
    applyPoint(data);
    setMessage("Punto de venta actualizado correctamente");
  };

  useEffect(() => {
    if (!assigningPoint) return;
    const ids = assignedRooms[assigningPoint.id];
    if (!ids) return;
    setSelectedRooms(ids);
  }, [assigningPoint, assignedRooms]);

  const toggleStatus = async () => {
    if (!editingPoint) return;
    setSavingPoint(true);
    setEditMessage("");
    const next = !editingPoint.isActive;
    const response = await fetch(`http://localhost:3000/sales-points/${editingPoint.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ ...editForm, isActive: next }),
    });
    const data = await response.json();
    setSavingPoint(false);
    if (!response.ok) { setEditMessage(data.message ?? "No fue posible cambiar el estado"); return; }
    applyPoint(data);
    setToggleConfirm(false);
    setMessage(next ? "Punto de venta activado correctamente" : "Punto de venta desactivado correctamente");
  };

  const nextId = String(points.length + 1).padStart(6, "0");
  const pageCount = Math.max(1, Math.ceil(points.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visiblePoints = points.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const rangeFrom = points.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeTo = Math.min(currentPage * pageSize, points.length);

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-lg font-bold text-white">{organizationName || "Organización"}</p>
            <h1 className="mt-1 text-2xl font-semibold">Ventas</h1>
          </div>
          <Link href={`/organizations/${params.id}`} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">Volver</Link>
        </div>

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-black">Puntos de venta</h2>
            <button type="button" onClick={() => setShowForm((current) => !current)} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950">{showForm ? "Cancelar" : "Crear PV"}</button>
          </div>
          {showForm && (
            <form onSubmit={submit} className="mt-5 grid gap-4 md:grid-cols-2">
              <label className="text-sm text-slate-300">Id<input readOnly value={nextId} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 font-mono text-cyan-300" /></label>
              <label className="text-sm text-slate-300">Nombre<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label>
              <label className="text-sm text-slate-300">Teléfono<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label>
              <label className="text-sm text-slate-300">Correo<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label>
              <label className="text-sm text-slate-300">Dirección<input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label>
              <label className="text-sm text-slate-300">Código postal<input value={postalCode} onChange={(event) => setPostalCode(event.target.value)} placeholder="Opcional" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label>
              <div className="md:col-span-2"><button className="rounded-lg bg-cyan-400 px-5 py-3 font-bold text-slate-950">Guardar PV</button></div>
            </form>
          )}
          {message && <p className="mt-4 text-sm text-cyan-300">{message}</p>}
        </section>

        <section className="mt-6 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
          <div ref={tableRef} className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-950 text-xs uppercase text-slate-400">
                <tr><th className="px-6 py-4">Id</th><th className="px-6 py-4">Nombre</th><th className="px-6 py-4">Organización</th><th className="px-6 py-4">Estado</th><th className="px-6 py-4">Salas asignadas</th><th className="px-6 py-4">Dirección</th><th className="px-6 py-4">Acciones</th></tr>
              </thead>
              <tbody>
                {points.length === 0 ? <tr><td colSpan={7} className="px-6 py-12 text-center text-slate-500">No hay puntos de venta registrados todavía.</td></tr> : visiblePoints.map((point) => {
                  const assignedNames = (assignedRooms[point.id] ?? []).map((roomId) => rooms.find((room) => room.id === roomId)?.name).filter(Boolean);
                  return <tr key={point.id} className="border-t border-slate-800"><td className="px-6 py-4 font-mono text-cyan-300">{point.publicCode ?? point.id}</td><td className="px-6 py-4">{point.name ?? "—"}</td><td className="px-6 py-4">{organizationName || "—"}</td><td className={`px-6 py-4 font-semibold ${point.isActive === false ? "text-rose-300" : "text-cyan-300"}`}>{point.isActive === false ? "INACTIVO" : "ACTIVO"}</td><td className="px-6 py-4">{assignedNames.length ? assignedNames.join(", ") : "—"}</td><td className="px-6 py-4">{point.address ?? "—"}</td><td className="px-6 py-4"><div className="flex flex-wrap gap-2"><Link href={`/organizations/${params.id}/puntos-venta/${point.id}/ventas-caja`} className="rounded-md bg-cyan-400 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-300">Vender</Link>{canAssign && <><button type="button" onClick={() => openEdit(point)} className="rounded-md border border-cyan-400/50 px-3 py-1 text-xs font-semibold text-cyan-300 hover:bg-cyan-400/10">Editar</button><button type="button" onClick={() => openAssign(point)} className="rounded-md border border-slate-600 px-3 py-1 text-xs text-slate-300 hover:border-cyan-400">Asignar salas</button></>}</div></td></tr>;
                })}
              </tbody>
            </table>
          </div>
          {points.length > 0 && (
            <Pagination
              page={currentPage}
              pageCount={pageCount}
              from={rangeFrom}
              to={rangeTo}
              total={points.length}
              onPageChange={setPage}
              itemLabel="puntos de venta"
              className="px-6"
            />
          )}
        </section>
      </div>

      {assigningPoint && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-cyan-400/40 bg-slate-950 p-6 text-white">
          <h2 className="text-xl font-semibold text-cyan-300">Asignar salas</h2>
          <p className="mt-2 text-sm text-slate-400">Punto de venta: {assigningPoint.name ?? assigningPoint.publicCode ?? "—"}. Estas salas serán las que el punto de venta pueda mostrar para vender cartones.</p>
          <div className="mt-5 max-h-80 space-y-2 overflow-y-auto">
            {rooms.length === 0 ? <p className="text-sm text-slate-400">No hay salas creadas en la organización.</p> : rooms.map((room) => <label key={room.id} className="flex items-center gap-3 rounded-lg border border-slate-700 px-4 py-3 text-sm"><input type="checkbox" checked={selectedRooms.includes(room.id)} onChange={() => toggleRoom(room.id)} className="h-4 w-4 accent-cyan-400" /><span>{room.name}</span><span className="font-mono text-xs text-cyan-300">{room.publicCode}</span></label>)}
          </div>
          {assignMessage && <p className="mt-4 text-sm text-rose-300">{assignMessage}</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={() => setAssigningPoint(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300">Cancelar</button>
            <button type="button" onClick={saveRooms} disabled={savingRooms} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{savingRooms ? "Guardando..." : "Guardar salas"}</button>
          </div>
        </div>
      </div>}

      {editingPoint && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-cyan-400/40 bg-slate-950 p-6 text-white">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-cyan-300">Editar punto de venta</h2>
            <span className="font-mono text-xs text-cyan-300">{editingPoint.publicCode}</span>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-slate-300">Nombre<input value={editForm.name} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
            <label className="text-sm text-slate-300">Teléfono<input value={editForm.phone} onChange={(event) => setEditForm({ ...editForm, phone: event.target.value })} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
            <label className="text-sm text-slate-300">Correo<input type="email" value={editForm.email} onChange={(event) => setEditForm({ ...editForm, email: event.target.value })} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
            <label className="text-sm text-slate-300">Dirección<input value={editForm.address} onChange={(event) => setEditForm({ ...editForm, address: event.target.value })} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
            <label className="text-sm text-slate-300 sm:col-span-2">Código postal<input value={editForm.postalCode} onChange={(event) => setEditForm({ ...editForm, postalCode: event.target.value })} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" /></label>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-slate-700 bg-slate-900 px-4 py-3">
            <span className="text-sm text-slate-400">Estado:</span>
            <strong className={`text-sm ${editingPoint.isActive === false ? "text-rose-300" : "text-cyan-300"}`}>{editingPoint.isActive === false ? "INACTIVO" : "ACTIVO"}</strong>
            {!toggleConfirm && <button type="button" onClick={() => setToggleConfirm(true)} className={`ml-auto rounded-md border px-3 py-1 text-xs font-semibold ${editingPoint.isActive === false ? "border-cyan-400/50 text-cyan-300" : "border-rose-400/50 text-rose-300"}`}>{editingPoint.isActive === false ? "Activar" : "Desactivar"}</button>}
          </div>
          {toggleConfirm && <div className="mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-200"><p>¿{editingPoint.isActive === false ? "Activar" : "Desactivar"} este punto de venta?{editingPoint.isActive !== false && " No podrá vender cartones mientras esté inactivo."}</p><div className="mt-3 flex gap-2"><button type="button" onClick={toggleStatus} disabled={savingPoint} className="rounded-md bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-950 disabled:opacity-50">{savingPoint ? "Guardando..." : "Confirmar"}</button><button type="button" onClick={() => setToggleConfirm(false)} className="rounded-md border border-slate-600 px-3 py-1 text-xs text-slate-300">Cancelar</button></div></div>}
          {editMessage && <p className="mt-4 text-sm text-rose-300">{editMessage}</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={() => setEditingPoint(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300">Cerrar</button>
            <button type="button" onClick={saveEdit} disabled={savingPoint} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{savingPoint ? "Guardando..." : "Guardar cambios"}</button>
          </div>
        </div>
      </div>}
    </main>
  );
}
