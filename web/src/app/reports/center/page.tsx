"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Pagination from "@/components/Pagination";
import { useAutoPageSize } from "@/lib/use-auto-page-size";

type Organization = { id: string; name: string; publicCode?: string };
type Winner = {
  gamePublicCode?: string;
  gameBingoAt: string;
  roomName?: string | null;
  prizeType: "line" | "bingo";
  cardNumber: number;
  prizeShare?: string | number | null;
  customerName?: string | null;
  customerDocument?: string | null;
  customerPhone?: string | null;
  salesPointName?: string | null;
};

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const money = (v: string | number | null | undefined) =>
  Number(v ?? 0).toLocaleString("es-CO", { maximumFractionDigits: 2 });
const formatDate = (v: string) => new Date(v).toLocaleDateString("es-CO");
const formatTime = (v: string) => new Date(v).toLocaleTimeString("es-CO", { hour12: false });
const prizeLabel = (type: string) => (type === "line" ? "Línea" : "Bingo");
const openDatePicker = (event: React.MouseEvent<HTMLInputElement>) => {
  try {
    event.currentTarget.showPicker?.();
  } catch {}
};

export default function ReportsCenterPage() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Winner[]>([]);
  const [message, setMessage] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState(1);
  const [queriedRange, setQueriedRange] = useState({ from: today(), to: today() });
  const { ref: tableRef, pageSize } = useAutoPageSize<HTMLDivElement>({ total: rows.length });

  useEffect(() => {
    const stored = localStorage.getItem("bingo_user");
    let role = "USUARIO";
    if (stored) {
      try {
        const user = JSON.parse(stored) as { roles?: Array<string | { code?: string }>; role?: string };
        const firstRole = user.roles?.[0];
        role = typeof firstRole === "string" ? firstRole : firstRole?.code ?? user.role ?? "USUARIO";
      } catch {}
    }
    const platform = role === "INGENIERIA" || role === "SUPER_ADMIN";
    const token = localStorage.getItem("bingo_access_token");
    fetch(`http://localhost:3000/organizations${platform ? "" : "/mine"}`, {
      headers: { Authorization: `Bearer ${token ?? ""}` },
    })
      .then((response) => (response.ok ? response.json() : []))
      .then((items: Organization[]) => {
        setOrganizations(items);
        const requested = new URLSearchParams(window.location.search).get("organizationId");
        const current = items.find((item) => item.id === requested) ?? items[0];
        if (current) {
          setOrganizationId(current.id);
          localStorage.setItem("bingo_active_organization_name", current.name);
        }
      });
  }, []);

  const selectedOrganization = organizations.find((item) => item.id === organizationId);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const rangeFrom = rows.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeTo = Math.min(currentPage * pageSize, rows.length);

  const search = async (targetOrganizationId = organizationId) => {
    if (!targetOrganizationId) {
      setMessage("No hay una organización disponible para consultar");
      return;
    }
    setMessage("");
    setLoaded(false);
    setPage(1);
    setQueriedRange({ from, to });
    const query = new URLSearchParams({ from, to, organizationId: targetOrganizationId });
    try {
      const response = await fetch(`http://localhost:3000/games/winners/report?${query}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("bingo_access_token") ?? ""}` },
      });
      const data = await response.json();
      if (!response.ok) {
        setRows([]);
        setLoaded(true);
        setMessage(data.message ?? "No se pudo consultar los ganadores");
        return;
      }
      setRows(Array.isArray(data) ? data : []);
      setLoaded(true);
    } catch {
      setRows([]);
      setLoaded(true);
      setMessage("No fue posible consultar los ganadores");
    }
  };

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    void search();
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void search();
  };

  const download = () => {
    const header = ["ID jugada", "Fecha", "Hora", "Tipo", "Sala", "C Ganador", "Premio ganado", "Ganador", "Cédula", "Teléfono"];
    const body = rows.map((winner) => [
      winner.gamePublicCode ?? "—",
      formatDate(winner.gameBingoAt),
      formatTime(winner.gameBingoAt),
      prizeLabel(winner.prizeType),
      winner.roomName ?? "—",
      winner.cardNumber,
      `$ ${money(winner.prizeShare)}`,
      winner.customerName ?? "No registrado",
      winner.customerDocument ?? "No registrada",
      winner.customerPhone ?? "No registrado",
    ]);
    const csv = [header, ...body]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(";"))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ganadores-${queriedRange.from}-${queriedRange.to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="min-h-screen bg-slate-950 p-8 text-white">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-center justify-between gap-4">
          <Link href={organizationId ? `/reports?organizationId=${organizationId}` : "/reports"} className="text-cyan-300">← Volver a Reportes</Link>
          <span className="text-sm text-slate-400">{selectedOrganization?.name ?? "Organización"}</span>
        </div>

        <h1 className="mt-6 text-3xl font-semibold text-cyan-300">Centro de reportes</h1>
        <p className="mt-3 text-slate-400">Módulo de consulta y generación de reportes.</p>

        <section className="mt-8 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            className="flex w-full items-center justify-between gap-4 p-6 text-left font-semibold"
          >
            <span>
              Ganadores
              <small className="ml-2 text-sm font-normal text-slate-400">Consulta por rango de fechas</small>
            </span>
            <span className="text-xl text-cyan-300">{open ? "−" : "+"}</span>
          </button>

          {open && (
            <div className="border-t border-slate-800 p-6">
              <form onSubmit={submit} className="grid gap-4 rounded-xl border border-slate-700 p-5 md:grid-cols-3">
                <label className="text-sm text-slate-300">
                  Fecha inicial
                  <input
                    required
                    type="date"
                    value={from}
                    onClick={openDatePicker}
                    onChange={(event) => setFrom(event.target.value)}
                    className="mt-2 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950 px-3 py-3"
                  />
                </label>
                <label className="text-sm text-slate-300">
                  Fecha final
                  <input
                    required
                    type="date"
                    value={to}
                    onClick={openDatePicker}
                    onChange={(event) => setTo(event.target.value)}
                    className="mt-2 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950 px-3 py-3"
                  />
                </label>
                <div className="flex items-end gap-3">
                  <button className="w-36 rounded-lg bg-cyan-400 py-2 text-sm font-bold text-slate-950">Consultar</button>
                  {loaded && (
                    <>
                      <button type="button" onClick={download} className="ml-auto w-36 rounded-lg bg-emerald-500 py-2 text-sm font-bold text-slate-950">Descargar Excel</button>
                      <button
                        type="button"
                        onClick={() => { setLoaded(false); setRows([]); setMessage(""); setPage(1); }}
                        className="w-36 rounded-lg border border-slate-600 py-2 text-sm font-bold text-slate-200 transition hover:border-cyan-400 hover:text-cyan-300"
                      >
                        Cerrar consulta
                      </button>
                    </>
                  )}
                </div>
              </form>

              {message && <p className="mt-4 text-rose-300">{message}</p>}

              {loaded && (
                <div className="mt-6">
                  <div ref={tableRef} className="overflow-hidden rounded-xl border border-slate-700">
                    <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-950 text-xs uppercase text-slate-400">
                        <tr>
                          {["ID jugada", "Fecha", "Hora", "Tipo", "Nombre de sala", "C Ganador", "Premio ganado", "Nombre del ganador", "Cédula", "Teléfono"].map((heading) => (
                            <th key={heading} className={heading === "C Ganador" ? "w-20 px-2 py-3" : "px-4 py-3"}>{heading}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleRows.map((winner, index) => (
                          <tr key={`${winner.gamePublicCode}-${winner.prizeType}-${winner.cardNumber}-${index}`} className="border-t border-slate-800">
                            <td className="whitespace-nowrap px-4 py-3 font-semibold">{winner.gamePublicCode ?? "—"}</td>
                            <td className="whitespace-nowrap px-4 py-3">{formatDate(winner.gameBingoAt)}</td>
                            <td className="whitespace-nowrap px-4 py-3">{formatTime(winner.gameBingoAt)}</td>
                            <td className="px-4 py-3">
                              <span className={`rounded px-2 py-1 text-xs font-bold ${winner.prizeType === "line" ? "bg-emerald-400/20 text-emerald-200" : "bg-yellow-400/20 text-yellow-200"}`}>
                                {prizeLabel(winner.prizeType)}
                              </span>
                            </td>
                            <td className="px-4 py-3">{winner.roomName ?? "—"}</td>
                            <td className="w-20 px-2 py-3 text-center font-semibold">{winner.cardNumber}</td>
                            <td className="px-4 py-3">$ {money(winner.prizeShare)}</td>
                            <td className="px-4 py-3">{winner.customerName ?? "No registrado"}</td>
                            <td className="px-4 py-3">{winner.customerDocument ?? "No registrada"}</td>
                            <td className="px-4 py-3">{winner.customerPhone ?? "No registrado"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                    {!rows.length && <p className="p-5 text-slate-400">No se encontraron ganadores para los filtros seleccionados.</p>}
                    {rows.length > 0 && (
                      <Pagination
                        page={currentPage}
                        pageCount={pageCount}
                        from={rangeFrom}
                        to={rangeTo}
                        total={rows.length}
                        onPageChange={setPage}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
