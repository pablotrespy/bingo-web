"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

type Prize = {
  gamePublicCode?: string;
  gameBingoAt: string;
  prizeType: "line" | "bingo";
  prizeShare?: string | number | null;
  customerName?: string | null;
  customerDocument?: string | null;
  roomName?: string | null;
  cardNumber: number;
  paymentStatus?: "POR PAGAR" | "PAGADO" | null;
  paidAt?: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);
const money = (value: string | number | null | undefined) => Number(value ?? 0).toLocaleString("es-CO", { maximumFractionDigits: 2 });
const label = (type: Prize["prizeType"]) => type === "line" ? "Línea" : "Bingo";

export default function PagarPremiosPage() {
  const params = useParams<{ id: string; salesPointId: string }>();
  const base = `/organizations/${params.id}/puntos-venta/${params.salesPointId}`;
  const [document, setDocument] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Prize[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(false);
  const [paying, setPaying] = useState(false);

  const search = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setMessage("");
    setSelected([]);
    setPreview(false);
    if (!document.trim()) { setRows([]); setMessage("Ingresa la cédula del cliente"); return; }
    const query = new URLSearchParams({ salesPointId: params.salesPointId, from, to, organizationId: params.id });
    const response = await fetch(`http://localhost:3000/games/winners/report?${query}`, { credentials: "include", cache: "no-store" });
    const data = await response.json();
    if (!response.ok) { setRows([]); setMessage(data.message ?? "No fue posible consultar los premios"); return; }
    const found = (Array.isArray(data) ? data : []).filter((item: Prize) => item.customerDocument === document.trim());
    setRows(found);
    if (!found.length) setMessage("No se encontraron premios para esta cédula en el período indicado");
  };

  const toggle = (key: string) => setSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  const keyFor = (row: Prize, index: number) => `${row.gamePublicCode}-${row.prizeType}-${row.cardNumber}-${index}`;
  const selectedRows = rows.filter((row, index) => selected.includes(keyFor(row, index)));

  const confirmPayment = async () => {
    if (!selectedRows.length || paying) return;
    setPaying(true); setMessage("Registrando pago...");
    const response = await fetch("http://localhost:3000/games/winners/payments", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ salesPointId: params.salesPointId, items: selectedRows.map((row) => ({ gamePublicCode: row.gamePublicCode, prizeType: row.prizeType, cardNumber: row.cardNumber, customerDocument: row.customerDocument })) }) });
    const data = await response.json();
    if (!response.ok) { setMessage(data.message ?? "No se pudo confirmar el pago"); setPaying(false); return; }
    const paidAt = data.paidAt ?? new Date().toISOString();
    setRows((current) => current.map((row, index) => selected.includes(keyFor(row, index)) ? { ...row, paymentStatus: "PAGADO", paidAt } : row));
    setMessage("Pago confirmado correctamente"); setPaying(false);
  };

  return <main className="min-h-screen bg-slate-950 p-6 text-white"><div className="mx-auto max-w-[1600px]"><div className="flex items-center justify-between"><Link href={`${base}/ventas-caja`} className="text-cyan-300">← Volver a Ventas y Caja</Link><div className="flex gap-2"><Link href={`${base}/caja`} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">Resumen</Link><Link href={`${base}/ventas-caja/ganadores`} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">Ganadores</Link></div></div><section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-6"><h1 className="text-3xl font-black">Pagar premios</h1><p className="mt-2 text-sm text-slate-400">Consulta los premios ganados por cédula y selecciona los que deseas pagar.</p><form onSubmit={search} className="mt-6 grid gap-4 rounded-xl border border-slate-700 p-5 md:grid-cols-4"><label className="text-sm text-slate-300 md:col-span-2">Cédula del cliente<input required value={document} onChange={(event) => setDocument(event.target.value)} placeholder="Número de cédula" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label><label className="text-sm text-slate-300">Fecha inicial<input required type="date" value={from} onClick={(event) => event.currentTarget.showPicker?.()} onChange={(event) => setFrom(event.target.value)} className="mt-2 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label><label className="text-sm text-slate-300">Fecha final<input required type="date" value={to} onClick={(event) => event.currentTarget.showPicker?.()} onChange={(event) => setTo(event.target.value)} className="mt-2 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label><button className="rounded-lg bg-cyan-400 px-4 py-3 font-bold text-slate-950 md:col-span-4 md:justify-self-end">Consultar premios</button></form>{message&&<p className="mt-4 text-amber-300">{message}</p>}{rows.length>0&&<div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]"><div className="min-w-0"><div className="overflow-x-auto rounded-xl border border-slate-700"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-950 text-xs uppercase text-slate-400"><tr><th className="px-4 py-3">Pagar</th><th className="px-4 py-3">ID jugada</th><th className="px-4 py-3">Premio</th><th className="px-4 py-3">Valor</th><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Hora</th><th className="px-4 py-3">Cartón</th><th className="px-4 py-3">Estado</th></tr></thead><tbody>{rows.map((row,index)=>{const date=new Date(row.gameBingoAt);return <tr key={keyFor(row,index)} className="border-t border-slate-800"><td className="px-4 py-3"><input type="checkbox" checked={selected.includes(keyFor(row,index))} onChange={()=>toggle(keyFor(row,index))} className="h-5 w-5 accent-cyan-400" /></td><td className="px-4 py-3 font-semibold">{row.gamePublicCode??"—"}</td><td className="px-4 py-3">{label(row.prizeType)}</td><td className="px-4 py-3 font-bold text-emerald-300">$ {money(row.prizeShare)}</td><td className="px-4 py-3">{date.toLocaleDateString("es-CO")}</td><td className="px-4 py-3">{date.toLocaleTimeString("es-CO",{hour12:false})}</td><td className="px-4 py-3">{row.cardNumber}</td><td className="px-4 py-3"><span className={`inline-flex whitespace-nowrap rounded-md border px-2 py-1 text-[10px] font-bold ${row.paymentStatus === "PAGADO" ? "border-rose-400 text-rose-300" : "border-emerald-400 text-emerald-300"}`}>{row.paymentStatus ?? "POR PAGAR"}</span></td></tr>})}</tbody></table></div><div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-300">Premios seleccionados: <b>{selectedRows.length}</b></p><button type="button" disabled={!selectedRows.length} onClick={()=>setPreview(true)} className="rounded-lg bg-cyan-400 px-5 py-3 font-bold text-slate-950 disabled:opacity-40">Aceptar premios seleccionados</button></div></div>{preview&&<aside className="rounded-xl border border-amber-400/40 bg-slate-950 p-5"><div className="flex items-center justify-between gap-3"><h2 className="text-xl font-bold text-amber-300">Vista previa</h2><div className="flex gap-2"><button type="button" disabled={paying || selectedRows.some((row) => row.paymentStatus === "PAGADO")} onClick={confirmPayment} className="rounded-lg bg-emerald-400 px-3 py-2 text-sm font-bold text-slate-950 disabled:opacity-40">{paying ? "Confirmando..." : "Confirmar pago"}</button><button type="button" onClick={()=>window.print()} className="rounded-lg bg-cyan-400 px-3 py-2 text-sm font-bold text-slate-950">Imprimir</button></div></div><div className="mt-4 grid grid-cols-1 gap-3">{selectedRows.map((row,index)=><article key={`preview-${keyFor(row,index)}`} className="rounded-lg border border-slate-400 bg-white p-4 text-sm text-slate-950"><p className="text-center font-black tracking-widest">BINGO-WEB</p><p className="mt-1 border-b border-dashed border-slate-500 pb-2 text-center">COMPROBANTE DE PAGO</p><div className="mt-3 space-y-1"><p><b>Cédula:</b> {row.customerDocument}</p><p><b>Nombre:</b> {row.customerName??"—"}</p><p><b>Premio:</b> {label(row.prizeType)} · <b>$ {money(row.prizeShare)}</b></p><p><b>Jugada:</b> {row.gamePublicCode??"—"} · Cartón {row.cardNumber}</p><p><b>Fecha y hora jugada:</b> {new Date(row.gameBingoAt).toLocaleString("es-CO",{hour12:false})}</p><p><b>Fecha y hora pago:</b> {row.paidAt ? new Date(row.paidAt).toLocaleString("es-CO",{hour12:false}) : "Pendiente de confirmar"}</p></div><p className="mt-6 border-t border-slate-400 pt-2 text-center text-xs">Firma del cliente</p></article>)}</div></aside>}</div>}</section></div></main>;
}
