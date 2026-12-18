"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Pagination from "@/components/Pagination";
import { useAutoPageSize } from "@/lib/use-auto-page-size";

type Winner = {
  gamePublicCode?: string;
  gameBingoAt: string;
  roomName?: string | null;
  prizeType: "line" | "bingo";
  cardNumber: number;
  prizeShare?: string | number | null;
  prizeTotal?: string | number | null;
  customerName?: string | null;
  customerDocument?: string | null;
  customerPhone?: string | null;
  salesPointName?: string | null;
  paymentStatus?: "POR PAGAR" | "PAGADO" | null;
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

export default function GanadoresPage() {
  const params = useParams<{ id: string; salesPointId: string }>();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Winner[]>([]);
  const [message, setMessage] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState(1);
  const [queriedRange, setQueriedRange] = useState({ from: today(), to: today() });
  const { ref: tableRef, pageSize } = useAutoPageSize<HTMLDivElement>({ total: rows.length });

  const base = `/organizations/${params.id}/puntos-venta/${params.salesPointId}`;

  const search = async () => {
    setMessage("");
    setPage(1);
    setQueriedRange({ from, to });
    const q = new URLSearchParams({
      salesPointId: params.salesPointId,
      from,
      to,
      organizationId: params.id,
    });
    const response = await fetch(`http://localhost:3000/games/winners/report?${q}`, {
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
  };

  useEffect(() => {
    search();
  }, [params.salesPointId, params.id]);

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const rangeFrom = rows.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeTo = Math.min(currentPage * pageSize, rows.length);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    search();
  };

  const download = () => {
    const header = ["ID jugada", "Fecha", "Hora", "Tipo", "Sala", "C Ganador", "Premio ganado", "Ganador", "Cédula", "Teléfono", "Estado"];
    const body = rows.map((w) => [
      w.gamePublicCode ?? "—",
      formatDate(w.gameBingoAt),
      formatTime(w.gameBingoAt),
      prizeLabel(w.prizeType),
      w.roomName ?? "—",
      w.cardNumber,
      `$ ${money(w.prizeShare)}`,
      w.customerName ?? "No registrado",
      w.customerDocument ?? "No registrada",
      w.customerPhone ?? "No registrado",
      w.paymentStatus ?? "POR PAGAR",
    ]);
    const csv = [header, ...body]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ganadores-pv-${queriedRange.from}-${queriedRange.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-[1600px]">
        <div className="flex items-center justify-between">
          <Link href={`${base}/ventas-caja`} className="text-cyan-300">← Volver a Ventas y Caja</Link>
          <div className="flex gap-1 rounded-lg border border-slate-700 p-1">
            <Link href={`${base}/caja`} className="rounded-md px-3 py-1.5 text-sm text-slate-300 hover:bg-cyan-400/10">Resumen de venta</Link>
            <Link href={`${base}/ventas-caja/detalle-venta`} className="rounded-md px-3 py-1.5 text-sm text-slate-300 hover:bg-cyan-400/10">Detalle de venta</Link>
            <Link href={`${base}/ventas-caja/ganadores`} className="rounded-md border border-cyan-400 bg-cyan-400/10 px-3 py-1.5 text-sm text-cyan-300">Ganadores</Link>
          </div>
        </div>

        <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h1 className="text-3xl font-black">Ganadores</h1>
          <p className="mt-2 text-sm text-slate-400">Punto de venta: {rows[0]?.salesPointName ?? "—"}</p>

          <form onSubmit={submit} className="mt-6 grid gap-4 rounded-xl border border-slate-700 p-5 md:grid-cols-3">
            <label className="text-sm text-slate-300">Fecha inicial
              <input required type="date" value={from} onClick={openDatePicker} onChange={(e) => setFrom(e.target.value)} className="mt-2 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" />
            </label>
            <label className="text-sm text-slate-300">Fecha final
              <input required type="date" value={to} onClick={openDatePicker} onChange={(e) => setTo(e.target.value)} className="mt-2 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" />
            </label>
            <button className="self-end rounded-lg bg-cyan-400 px-4 py-3 font-bold text-slate-950">Consultar</button>
          </form>

          {message && <p className="mt-4 text-rose-300">{message}</p>}

          {loaded && (
            <div className="mt-6">
              <div className="mt-3 flex justify-end print:hidden">
                <button type="button" onClick={download} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-bold text-slate-950">Descargar Excel</button>
              </div>

              <div ref={tableRef} className="mt-6 overflow-hidden rounded-xl border border-slate-700">
                <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-950 text-xs uppercase text-slate-400">
                    <tr>
                      {["ID jugada", "Fecha", "Hora", "Tipo", "Nombre de sala", "C Ganador", "Premio ganado", "Nombre del ganador", "Cédula", "Teléfono", "Estado"].map((h) => (
                        <th key={h} className={h === "C Ganador" ? "w-20 px-2 py-3" : "px-4 py-3"}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((w, index) => (
                      <tr key={`${w.gamePublicCode}-${w.prizeType}-${w.cardNumber}-${index}`} className="border-t border-slate-800">
                        <td className="whitespace-nowrap px-4 py-3 font-semibold">{w.gamePublicCode ?? "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3">{formatDate(w.gameBingoAt)}</td>
                        <td className="whitespace-nowrap px-4 py-3">{formatTime(w.gameBingoAt)}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded px-2 py-1 text-xs font-bold ${w.prizeType === "line" ? "bg-emerald-400/20 text-emerald-200" : "bg-yellow-400/20 text-yellow-200"}`}>
                            {prizeLabel(w.prizeType)}
                          </span>
                        </td>
                        <td className="px-4 py-3">{w.roomName ?? "—"}</td>
                        <td className="w-20 px-2 py-3 text-center font-semibold">{w.cardNumber}</td>
                        <td className="px-4 py-3">$ {money(w.prizeShare)}</td>
                        <td className="px-4 py-3">{w.customerName ?? "No registrado"}</td>
                        <td className="px-4 py-3">{w.customerDocument ?? "No registrada"}</td>
                        <td className="px-4 py-3">{w.customerPhone ?? "No registrado"}</td>
                        <td className="whitespace-nowrap px-4 py-3"><span className={`inline-flex whitespace-nowrap rounded-md border px-2 py-1 text-[10px] font-bold ${w.paymentStatus === "PAGADO" ? "border-rose-400 text-rose-300" : "border-emerald-400 text-emerald-300"}`}>{w.paymentStatus ?? "POR PAGAR"}</span></td>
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
        </section>
      </div>
    </main>
  );
}
