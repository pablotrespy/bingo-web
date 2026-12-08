"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type AutoPageSizeOptions = {
  total?: number;
  min?: number;
  max?: number;
  fallback?: number;
  reserve?: number;
  rowSelector?: string;
};

/**
 * Calcula cuántas filas caben en pantalla sin desplazamiento vertical.
 * Se vuelve a medir cuando cambia el contenido, la ventana o el layout.
 */
export function useAutoPageSize<T extends HTMLElement = HTMLDivElement>({
  total = 0,
  min = 5,
  max = 40,
  fallback = 10,
  reserve = 88,
  rowSelector = "tbody tr",
}: AutoPageSizeOptions = {}) {
  const ref = useRef<T | null>(null);
  const [pageSize, setPageSize] = useState(fallback);

  const measure = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    const top = Math.max(0, element.getBoundingClientRect().top);
    const header = element.querySelector("thead, [data-header]") as HTMLElement | null;
    const headerHeight = header?.getBoundingClientRect().height || 0;
    const available = window.innerHeight - top - reserve - headerHeight;
    const firstRow = element.querySelector(rowSelector) as HTMLElement | null;
    const rowHeight = firstRow?.getBoundingClientRect().height || 41;
    const fit = Math.floor(available / Math.max(rowHeight, 1));
    const next = Math.max(min, Math.min(max, Number.isFinite(fit) ? fit : fallback));
    setPageSize((current) => (current === next ? current : next));
  }, [fallback, max, min, reserve, rowSelector]);

  useEffect(() => {
    const frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  });

  useEffect(() => {
    const handleResize = () => requestAnimationFrame(measure);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [measure]);

  // `total` forma parte de la firma para que los consumidores puedan
  // forzar una nueva medición cuando llegan datos nuevos.
  void total;

  return { ref, pageSize, measure };
}
