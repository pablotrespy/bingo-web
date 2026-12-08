"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Pagination from "@/components/Pagination";
import { useAutoPageSize } from "@/lib/use-auto-page-size";

type Organization = { id: string; name: string; publicCode?: string };
type Customer = {
  id: string;
  fullName?: string | null;
  document: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  cityDepartment?: string | null;
  postalCode?: string | null;
};
type CustomerForm = {
  phone: string;
  email: string;
  address: string;
  cityDepartment: string;
  postalCode: string;
};
type CustomerPage = {
  rows: Customer[];
  total: number;
  page: number;
  pageSize: number;
};
type StoredUser = { roles?: Array<string | { code?: string }>; role?: string };

const API = "http://localhost:3000";
const ALLOWED = ["INGENIERIA", "SUPER_ADMIN", "ORG_ADMIN"];

const roleCodes = (user: StoredUser | null) => {
  if (!user) return [];
  const roles = Array.isArray(user.roles) ? user.roles : [];
  const codes = roles
    .map((role) => (typeof role === "string" ? role : role?.code))
    .filter((code): code is string => Boolean(code));
  if (!codes.length && user.role) codes.push(user.role);
  return codes;
};

const headers = () => ({ Authorization: `Bearer ${localStorage.getItem("bingo_access_token") ?? ""}` });
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export default function ClientsReportPage() {
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [rows, setRows] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerForm>({ phone: "", email: "", address: "", cityDepartment: "", postalCode: "" });
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const { ref: tableRef, pageSize } = useAutoPageSize<HTMLDivElement>({ total });

  useEffect(() => {
    let stored: StoredUser | null = null;
    try {
      stored = JSON.parse(localStorage.getItem("bingo_user") ?? "null") as StoredUser | null;
    } catch {}
    const roles = roleCodes(stored);
    const allowed = roles.some((role) => ALLOWED.includes(role));
    setAuthorized(allowed);
    if (!allowed) return;

    const platform = roles.some((role) => ["INGENIERIA", "SUPER_ADMIN"].includes(role));
    fetch(`${API}/organizations${platform ? "" : "/mine"}`, { headers: headers() })
      .then((response) => (response.ok ? response.json() : []))
      .then((items: Organization[]) => {
        setOrganizations(items);
        const requested = new URLSearchParams(window.location.search).get("organizationId");
        const current = items.find((item) => item.id === requested) ?? items[0];
        if (current) {
          setOrganizationId(current.id);
          setOrganizationName(current.name);
          localStorage.setItem("bingo_active_organization_name", current.name);
        } else {
          setLoaded(true);
          setMessage("No hay una organización disponible para consultar");
        }
      })
      .catch(() => {
        setLoaded(true);
        setMessage("No fue posible cargar la organización");
      });
  }, []);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    setLoading(true);
    setMessage("");
    setNotice("");
    const query = new URLSearchParams({ page: String(currentPage), pageSize: String(pageSize) });
    fetch(`${API}/customers/organization/${organizationId}?${query}`, { headers: headers() })
      .then(async (response) => {
        const data = await response.json();
        if (!active) return;
        if (!response.ok) {
          setRows([]);
          setTotal(0);
          setMessage(data.message ?? "No se pudo consultar la planilla de clientes");
          return;
        }
        setRows(Array.isArray(data.rows) ? data.rows : []);
        setTotal(Number(data.total ?? 0));
      })
      .catch(() => {
        if (!active) return;
        setRows([]);
        setTotal(0);
        setMessage("No fue posible consultar la planilla de clientes");
      })
      .finally(() => {
        if (!active) return;
        setLoaded(true);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [organizationId, currentPage, pageSize]);

  const from = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const to = Math.min(currentPage * pageSize, total);

  const download = async () => {
    if (!organizationId) return;
    try {
      const all: Customer[] = [];
      let current = 1;
      let guard = 0;
      while (guard < 100) {
        guard += 1;
        const query = new URLSearchParams({ page: String(current), pageSize: "100" });
        const response = await fetch(`${API}/customers/organization/${organizationId}?${query}`, { headers: headers() });
        if (!response.ok) throw new Error("No se pudo exportar");
        const data = (await response.json()) as CustomerPage;
        all.push(...(Array.isArray(data.rows) ? data.rows : []));
        if (all.length >= Number(data.total ?? 0) || !data.rows?.length) break;
        current += 1;
      }
      const header = ["Nombre", "Cédula", "Teléfono", "Correo", "Ciudad"];
      const body = all.map((customer) => [
        customer.fullName ?? "",
        customer.document ?? "",
        customer.phone ?? "",
        customer.email ?? "",
        customer.cityDepartment ?? "",
      ]);
      const csv = [header, ...body]
        .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(";"))
        .join("\r\n");
      const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `clientes-${organizationName || "organizacion"}-${today()}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage("No fue posible exportar la planilla de clientes");
    }
  };

  const openEdit = (customer: Customer) => {
    setEditing(customer);
    setForm({
      phone: customer.phone ?? "",
      email: customer.email ?? "",
      address: customer.address ?? "",
      cityDepartment: customer.cityDepartment ?? "",
      postalCode: customer.postalCode ?? "",
    });
    setEditError("");
  };

  const closeEdit = () => {
    if (saving) return;
    setEditing(null);
    setEditError("");
  };

  const saveEdit = async () => {
    if (!editing || !organizationId) return;
    setSaving(true);
    setEditError("");
    try {
      const response = await fetch(`${API}/customers/organization/${organizationId}/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...headers() },
        body: JSON.stringify(form),
      });
      const data = await response.json();
      if (!response.ok) {
        setEditError(data.message ?? "No se pudo actualizar el cliente");
        return;
      }
      const updated = data as Customer;
      setRows((current) => current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
      setEditing(null);
      setNotice("Cliente actualizado correctamente");
    } catch {
      setEditError("No fue posible actualizar el cliente");
    } finally {
      setSaving(false);
    }
  };

  if (authorized === false) {
    return (
      <main className="min-h-screen bg-slate-950 p-8 text-white">
        <div className="mx-auto max-w-3xl rounded-2xl border border-rose-400/40 bg-slate-900 p-8">
          <h1 className="text-2xl font-semibold text-rose-300">Acceso restringido</h1>
          <p className="mt-3 text-slate-300">No tiene permiso para consultar la planilla de Clientes Usuarios.</p>
          <Link href="/dashboard" className="mt-6 inline-block text-cyan-300">← Volver al inicio</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 p-8 text-white">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-center justify-between gap-4">
          <Link href={organizationId ? `/reports?organizationId=${organizationId}` : "/reports"} className="text-cyan-300">← Volver a Reportes</Link>
          <span className="text-sm text-slate-400">{organizationName || "Organización"}</span>
        </div>

        <h1 className="mt-6 text-3xl font-semibold text-cyan-300">Clientes Usuarios</h1>
        <p className="mt-3 text-slate-400">Planilla de clientes registrados de la organización.</p>

        <section className="mt-8 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="text-sm text-slate-400">
              {loading ? "Cargando clientes..." : `${total} cliente${total === 1 ? "" : "s"} registrado${total === 1 ? "" : "s"}`}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={download}
                disabled={!loaded || total === 0}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Descargar Excel
              </button>
            </div>
          </div>

          {message && <p className="px-5 pb-4 text-rose-300">{message}</p>}
          {notice && <p className="px-5 pb-4 text-emerald-300">{notice}</p>}

          <div ref={tableRef} className="overflow-x-auto border-t border-slate-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-950 text-xs uppercase text-slate-400">
                <tr>
                  {["Nombre", "Cédula", "Teléfono", "Correo", "Ciudad", "Acciones"].map((heading) => (
                    <th key={heading} className="px-4 py-3">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((customer) => (
                  <tr key={customer.id} className="border-t border-slate-800">
                    <td className="px-4 py-3">{customer.fullName ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold">{customer.document}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer.phone ?? "—"}</td>
                    <td className="px-4 py-3">{customer.email ?? "—"}</td>
                    <td className="px-4 py-3">{customer.cityDepartment ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <button type="button" onClick={() => openEdit(customer)} className="rounded-lg border border-cyan-400/60 px-3 py-1.5 text-sm font-semibold text-cyan-300 hover:bg-cyan-400/10">Editar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loaded && !rows.length && !message && <p className="p-5 text-slate-400">No hay clientes registrados en esta organización.</p>}
          </div>

          <Pagination
            page={currentPage}
            pageCount={pageCount}
            from={from}
            to={to}
            total={total}
            onPageChange={setPage}
            disabled={loading}
            itemLabel="clientes"
          />
        </section>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold text-cyan-300">Editar cliente</h2>
                <p className="mt-1 text-sm text-slate-400">Nombre y cédula no se pueden modificar.</p>
              </div>
              <button type="button" onClick={closeEdit} disabled={saving} className="text-2xl leading-none text-slate-400 hover:text-white">×</button>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <label className="text-sm text-slate-300">
                Nombre completo
                <input value={editing.fullName ?? ""} disabled className="mt-1 w-full cursor-not-allowed rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 text-slate-400" />
              </label>
              <label className="text-sm text-slate-300">
                Cédula
                <input value={editing.document} disabled className="mt-1 w-full cursor-not-allowed rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 text-slate-400" />
              </label>
              <label className="text-sm text-slate-300">
                Teléfono
                <input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" />
              </label>
              <label className="text-sm text-slate-300">
                Correo
                <input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" />
              </label>
              <label className="text-sm text-slate-300">
                Dirección
                <input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" />
              </label>
              <label className="text-sm text-slate-300">
                Ciudad y departamento
                <input value={form.cityDepartment} onChange={(event) => setForm({ ...form, cityDepartment: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" />
              </label>
              <label className="text-sm text-slate-300">
                Código postal
                <input value={form.postalCode} onChange={(event) => setForm({ ...form, postalCode: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" />
              </label>
            </div>

            {editError && <p className="mt-4 text-rose-300">{editError}</p>}

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={closeEdit} disabled={saving} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 disabled:opacity-40">Cancelar</button>
              <button type="button" onClick={saveEdit} disabled={saving} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40">{saving ? "Guardando..." : "Guardar cambios"}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
