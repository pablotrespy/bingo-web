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

  const search = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setMessage("");
    setSelected([]);
    if (!document.trim()) { setRows([]); setMessage("Ingresa la cédula del cliente"); return; }
    const query = new URLSearchParams({ salesPointId: params.salesPointId, from, to, organizationId: params.id });
    const response = await fetch(`http://localhost:3000/games/winners/report?${query}`, { headers: { Authorization: `Bearer ${localStorage.getItem("bingo_access_token") ?? ""}` }, cache: "no-store" });
    const data = await response.json();
    if (!response.ok) { setRows([]); setMessage(data.message ?? "No fue posible consultar los premios"); return; }
    const found = (Array.isArray(data) ? data : []).filter((item: Prize) => item.customerDocument === document.trim());
    setRows(found);
    if (!found.length) setMessage("No se encontraron premios para esta cédula en el período indicado");
  };

  const toggle = (key: string) => setSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  const selectedRows = rows.filter((row, index) => selected.includes(`${row.gamePublicCode}-${row.prizeType}-${row.cardNumber}-${index}`));

  return <main className="min-h-screen bg-slate-950 p-6 text-white"><div className="mx-auto max-w-6xl"><div className="flex items-center justify-between"><Link href={`${base}/ventas-caja`} className="text-cyan-300">← Volver a Ventas y Caja</Link><div className="flex gap-2"><Link href={`${base}/caja`} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">Resumen</Link><Link href={`${base}/ventas-caja/ganadores`} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">Ganadores</Link></div></div><section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-6"><h1 className="text-3xl font-black">Pagar premios</h1><p className="mt-2 text-sm text-slate-400">Consulta los premios ganados por cédula y selecciona los que deseas pagar.</p><form onSubmit={search} className="mt-6 grid gap-4 rounded-xl border border-slate-700 p-5 md:grid-cols-4"><label className="text-sm text-slate-300 md:col-span-2">Cédula del cliente<input required value={document} onChange={(event) => setDocument(event.target.value)} placeholder="Número de cédula" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label><label className="text-sm text-slate-300">Fecha inicial<input required type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label><label className="text-sm text-slate-300">Fecha final<input required type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3" /></label><button className="rounded-lg bg-cyan-400 px-4 py-3 font-bold text-slate-950 md:col-span-4 md:justify-self-end">Consultar premios</button></form>{message&&<p className="mt-4 text-amber-300">{message}</p>}{rows.length>0&&<><div className="mt-6 overflow-x-auto rounded-xl border border-slate-700"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-950 text-xs uppercase text-slate-400"><tr><th className="px-4 py-3">Pagar</th><th className="px-4 py-3">ID jugada</th><th className="px-4 py-3">Premio</th><th className="px-4 py-3">Valor</th><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Hora</th><th className="px-4 py-3">Cartón</th></tr></thead><tbody>{rows.map((row,index)=>{const key=`${row.gamePublicCode}-${row.prizeType}-${row.cardNumber}-${index}`;const date=new Date(row.gameBingoAt);return <tr key={key} className="border-t border-slate-800"><td className="px-4 py-3"><input type="checkbox" checked={selected.includes(key)} onChange={()=>toggle(key)} className="h-5 w-5 accent-cyan-400" /></td><td className="px-4 py-3 font-semibold">{row.gamePublicCode??"—"}</td><td className="px-4 py-3">{label(row.prizeType)}</td><td className="px-4 py-3 font-bold text-emerald-300">$ {money(row.prizeShare)}</td><td className="px-4 py-3">{date.toLocaleDateString("es-CO")}</td><td className="px-4 py-3">{date.toLocaleTimeString("es-CO",{hour12:false})}</td><td className="px-4 py-3">{row.cardNumber}</td></tr>})}</tbody></table></div><div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-300">Premios seleccionados: <b>{selectedRows.length}</b></p><button type="button" disabled={!selectedRows.length} onClick={()=>window.print()} className="rounded-lg bg-cyan-400 px-5 py-3 font-bold text-slate-950 disabled:opacity-40">Imprimir tirillas</button></div><div className="print-ticket-area mt-6 hidden gap-4 print:flex">{selectedRows.map((row,index)=><article key={`${row.gamePublicCode}-${row.prizeType}-${index}`} className="w-[80mm] rounded-lg border border-slate-400 bg-white p-4 text-sm text-slate-950"><div className="text-center"><p className="font-black tracking-widest">BINGO-WEB</p><p className="border-b border-dashed border-slate-500 pb-2">COMPROBANTE DE PREMIO</p></div><div className="mt-4 space-y-2"><p><b>Cédula:</b> {row.customerDocument}</p><p><b>Ganador:</b> {row.customerName??"—"}</p><p><b>Jugada:</b> {row.gamePublicCode??"—"}</p><p><b>Premio:</b> {label(row.prizeType)}</p><p><b>Valor:</b> $ {money(row.prizeShare)}</p><p><b>Fecha y hora:</b> {new Date(row.gameBingoAt).toLocaleString("es-CO",{hour12:false})}</p></div><div className="mt-10 border-t border-slate-500 pt-2 text-center">Firma del cliente</div></article>)}</div></>}</section></div></main>;
}
