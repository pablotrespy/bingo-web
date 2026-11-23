"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export default function SessionGuard() {
  const pathname = usePathname();
  const [salesPath, setSalesPath] = useState(false);
  const [role, setRole] = useState("USUARIO");
  useEffect(() => {
    setSalesPath(window.location.pathname.includes("/ventas-caja"));
    try {
      const user = JSON.parse(localStorage.getItem("bingo_user") ?? "{}");
      const firstRole = Array.isArray(user.roles) ? user.roles[0] : user.role;
      setRole(typeof firstRole === "string" ? firstRole : firstRole?.code || firstRole?.name || "USUARIO");
    } catch { setRole("USUARIO"); }
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (...args) => {
      const response = await originalFetch(...args);

      if (response.status === 401 && window.location.pathname !== "/login") {
        localStorage.removeItem("bingo_access_token");
        localStorage.removeItem("bingo_user");
        window.location.assign("/login");
      }

      return response;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, [pathname]);

  if (pathname === "/login" || pathname.includes("/tablero")) return null;
  return <div className="fixed right-6 top-4 z-[100] flex items-center gap-3"><span className="text-sm font-semibold text-cyan-300">{role}</span><button type="button" onClick={() => { localStorage.removeItem("bingo_access_token"); localStorage.removeItem("bingo_user"); window.location.assign("/login"); }} className="rounded-lg border border-cyan-400 bg-slate-950 px-4 py-2 text-sm font-semibold text-cyan-300 hover:bg-cyan-400/10">Salir</button></div>;
}
