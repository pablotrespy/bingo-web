"use client";
import Link from "next/link";

export default function ReportsPage() {
  return <main className="min-h-screen bg-slate-950 p-8 text-white"><h1 className="text-3xl font-semibold text-cyan-300">Reportes</h1><p className="mt-3 text-slate-400">Selecciona una opción para continuar.</p><section className="mt-8 grid max-w-3xl gap-4 md:grid-cols-2"><Link href="/reports/center" className="rounded-2xl border border-slate-800 bg-slate-900 p-5 hover:border-cyan-400"><h2 className="text-lg font-semibold text-cyan-300">Centro de reportes</h2><p className="mt-2 text-sm text-slate-400">Consultar y generar reportes.</p></Link><Link href="/audit" className="rounded-2xl border border-slate-800 bg-slate-900 p-5 hover:border-cyan-400"><h2 className="text-lg font-semibold text-cyan-300">Auditoría</h2><p className="mt-2 text-sm text-slate-400">Consultar trazabilidad y eventos.</p></Link></section></main>;
}
