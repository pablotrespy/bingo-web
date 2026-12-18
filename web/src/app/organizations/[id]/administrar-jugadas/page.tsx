"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SyntheticEvent } from "react";

type Local = { id: string };
type Template = { createdAt?: number; name: string; cardValue: string; totalPrize: string; linePrize: string; linePercent: string; bingoPrize: string; bingoPercent: string };

export default function AdministrarJugadasPage() {
  const { id } = useParams<{ id: string }>();
  const [organizationName, setOrganizationName] = useState("");
  const [role, setRole] = useState("USUARIO");
  const [localId, setLocalId] = useState("");
  const [tab, setTab] = useState<"inicio" | "crear" | "lista" | "configurar" | "plantillas">("inicio");
  const [templatePicker, setTemplatePicker] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatePrizeFilter, setTemplatePrizeFilter] = useState("");
  const [templateCardFilter, setTemplateCardFilter] = useState("");
  const [templatePage, setTemplatePage] = useState(1); const clearTemplateFilters = () => { setTemplatePrizeFilter(""); setTemplateCardFilter(""); setTemplatePage(1); };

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
      if (event.data?.type === "template-close") setTab("plantillas");
    };
    window.addEventListener("message", handleCreated);
    return () => window.removeEventListener("message", handleCreated);
  }, []);

  const createHref = `/organizations/${id}/creacion-bingo`;
  const href = tab === "lista"
    ? `/organizations/${id}/locals/virtual/lista-jugadas?organization=1`
    : createHref;

  useEffect(() => {
    if (tab === "plantillas") {
      try { const items = JSON.parse(localStorage.getItem("bingo_templates") ?? "[]") as Template[]; setTemplates(items.map((item, index) => ({ item, order: item.createdAt ?? index })).sort((a, b) => b.order - a.order).map(({ item }) => item)); } catch { setTemplates([]); }
    }
  }, [tab]);

  const filteredTemplates = templates.filter((template) =>
    (!templatePrizeFilter || Number(template.totalPrize) === Number(templatePrizeFilter)) &&
    (!templateCardFilter || Number(template.cardValue) === Number(templateCardFilter)),
  );
  const templatesPerPage = 10;
  const templatePageCount = Math.max(1, Math.ceil(filteredTemplates.length / templatesPerPage));
  const visibleTemplates = filteredTemplates.slice((templatePage - 1) * templatesPerPage, templatePage * templatesPerPage);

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
          <button onClick={() => { clearTemplateFilters(); setTab("inicio"); setTemplatePicker(false); }} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "inicio" || tab === "crear" ? "bg-cyan-400 text-slate-950" : "border border-slate-700 text-slate-400"}`}>
            Crear bingo
          </button>
          <button onClick={() => setTab("lista")} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "lista" ? "bg-cyan-400 text-slate-950" : "border border-slate-700 text-slate-400"}`}>
            Lista de jugadas
          </button>
          <button onClick={() => setTab("configurar")} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "configurar" ? "bg-cyan-400 text-slate-950" : "border border-slate-700 text-slate-400"}`}>Configurar jugadas</button>
          <button onClick={() => setTab("plantillas")} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "plantillas" ? "bg-cyan-400 text-slate-950" : "border border-slate-700 text-slate-400"}`}>Plantillas</button>
          <button disabled className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-500">Crear tipo de jugadas</button>
        </nav>
        <style jsx>{`nav + section { grid-template-columns: minmax(0, 1fr); }`}</style>

        {tab === "inicio" ? <section className="mt-4 grid max-w-5xl grid-cols-1 gap-5 md:grid-cols-2"><button type="button" onClick={() => { clearTemplateFilters(); setTab("crear"); setTemplatePicker(false); }} className="rounded-2xl border border-cyan-400 bg-slate-900 p-8 text-left hover:bg-slate-800"><h1 className="text-2xl font-black text-cyan-300">Bingo individual</h1><p className="mt-3 text-slate-400">Crear una jugada manualmente, sin utilizar una plantilla.</p></button><button type="button" onClick={() => { setTab("plantillas"); setTemplatePicker(true); }} className="rounded-2xl border border-cyan-400 bg-slate-900 p-8 text-left hover:bg-slate-800"><h1 className="text-2xl font-black text-cyan-300">Bingo desde plantilla</h1><p className="mt-3 text-slate-400">Seleccionar una plantilla por premio total y valor del cartón.</p></button></section> : tab === "plantillas" ? <section className="mt-4 rounded-2xl border border-slate-800 bg-slate-900 p-6"><h1 className="text-3xl font-black">Plantillas guardadas</h1><div className="mt-5 grid gap-3 md:grid-cols-2"><input value={templatePrizeFilter} onChange={event=>{setTemplatePrizeFilter(event.target.value);setTemplatePage(1)}} placeholder="Filtrar por premio total" className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white" /><input value={templateCardFilter} onChange={event=>{setTemplateCardFilter(event.target.value);setTemplatePage(1)}} placeholder="Filtrar por valor del cartón" className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white" /></div>{filteredTemplates.length === 0 ? <p className="mt-6 text-slate-400">No hay plantillas guardadas.</p> : <><div className="mt-6 overflow-x-auto rounded-xl border border-slate-700"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-slate-950 text-cyan-300"><tr><th className="px-3 py-2 font-bold">Nombre</th><th className="px-3 py-2 font-bold">Premio total</th><th className="px-3 py-2 font-bold">Valor cartón</th><th className="px-5 py-4 text-center font-bold">Editar</th></tr></thead><tbody>{visibleTemplates.map((template) => <tr key={template.name} className="border-t border-slate-700 text-slate-200"><td className="px-5 py-4"><button type="button" onClick={() => { localStorage.setItem(templatePicker ? "bingo_template_prefill" : "bingo_template_edit", JSON.stringify(template)); setTab(templatePicker ? "crear" : "configurar"); setTemplatePicker(false); }} className="font-bold text-cyan-300 underline-offset-4 hover:underline focus-visible:underline">{template.name}</button></td><td className="px-3 py-2">{template.totalPrize}</td><td className="px-3 py-2">{template.cardValue}</td><td className="px-3 py-2 text-center"><button type="button" onClick={() => { localStorage.setItem(templatePicker ? "bingo_template_prefill" : "bingo_template_edit", JSON.stringify(template)); setTab(templatePicker ? "crear" : "configurar"); setTemplatePicker(false); }} className="rounded-lg border border-cyan-400 px-3 py-2 text-cyan-300">{templatePicker?"Seleccionar":"Editar"}</button></td></tr>)}</tbody></table></div><div className="mt-3 flex items-center justify-between text-sm text-slate-400"><span> Página {templatePage} de {templatePageCount}</span><div className="flex gap-2"><button type="button" disabled={templatePage<=1} onClick={()=>setTemplatePage(page=>Math.max(1,page-1))} className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40">Anterior</button><button type="button" disabled={templatePage>=templatePageCount} onClick={()=>setTemplatePage(page=>Math.min(templatePageCount,page+1))} className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40">Siguiente</button></div></div></>}</section> : <iframe
          key={`${href}-${tab}-${templatePicker ? "picker" : "form"}`}
          title={tab === "lista" ? "Lista de jugadas" : "Formulario crear bingo"}
          src={href}
          onLoad={onLoad}
          className="mt-4 h-[900px] w-full rounded-2xl border border-slate-800 bg-slate-950"
        />}
      </div>
    </main>
  );
}


