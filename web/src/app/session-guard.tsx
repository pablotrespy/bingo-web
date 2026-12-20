"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isSalesPointUser, landingPath } from "@/lib/landing-route";

export default function SessionGuard() {
  const pathname = usePathname();
  const [label, setLabel] = useState("USUARIO");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (pathname.startsWith("/obs")) {
      setReady(true);
      return;
    }
    const inSalesPoint = window.location.pathname.includes("/puntos-venta/");
    try {
      const user = JSON.parse(localStorage.getItem("bingo_user") ?? "{}");
      const firstRole = Array.isArray(user.roles) ? user.roles[0] : user.role;
      const role = typeof firstRole === "string" ? firstRole : firstRole?.code || firstRole?.name || "USUARIO";
      const name = typeof user.fullName === "string" && user.fullName.trim() ? user.fullName : user.email || role;
      setLabel(inSalesPoint ? name : role);

      // Un usuario de ventas vive dentro de su punto de venta: solo puede
      // navegar por las páginas del PV y por la lista informativa de jugadas.
      if (isSalesPointUser(user) && user.organizationId && user.salesPointId) {
        const organizationId = encodeURIComponent(user.organizationId);
        const salesPointId = encodeURIComponent(user.salesPointId);
        const currentPath = window.location.pathname;
        const salesPointBase = `/organizations/${organizationId}/puntos-venta/${salesPointId}`;
        const allowed =
          currentPath === salesPointBase ||
          currentPath.startsWith(`${salesPointBase}/`) ||
          currentPath.startsWith(`/organizations/${organizationId}/locals/virtual/lista-jugadas`) ||
          currentPath === "/change-password" ||
          currentPath === "/login";
        if (!allowed) {
          window.location.replace(landingPath(user));
          return;
        }
      }
    } catch { setLabel("USUARIO"); }
    setReady(true);
    const originalFetch = window.fetch.bind(window);
    const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

    window.fetch = async (input, init) => {
      const requestInit: RequestInit = { ...init, credentials: init?.credentials ?? "include" };
      const normalizedInput = typeof input === "string" && input.startsWith("http://localhost:3000")
        ? `${apiBase}${input.slice("http://localhost:3000".length)}`
        : input;
      const response = await originalFetch(normalizedInput, requestInit);

      if (response.status === 401 && window.location.pathname !== "/login") {
        void originalFetch("http://localhost:3000/auth/logout", { method: "POST", credentials: "include" });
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

  if (
    !ready ||
    pathname === "/login" ||
    pathname.includes("/tablero") ||
    pathname.startsWith("/obs")
  )
    return null;
  return <div className="fixed right-6 top-4 z-[100] flex items-center gap-3"><span className="text-sm font-semibold text-cyan-300">{label}</span><button type="button" onClick={() => { void fetch("http://localhost:3000/auth/logout", { method: "POST", credentials: "include" }); localStorage.removeItem("bingo_access_token"); localStorage.removeItem("bingo_user"); window.location.assign("/login"); }} className="rounded-lg border border-cyan-400 bg-slate-950 px-4 py-2 text-sm font-semibold text-cyan-300 hover:bg-cyan-400/10">Salir</button></div>;
}
