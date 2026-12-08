"use client";

type PaginationProps = {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  itemLabel?: string;
  className?: string;
};

export default function Pagination({
  page,
  pageCount,
  from,
  to,
  total,
  onPageChange,
  disabled = false,
  itemLabel = "registros",
  className = "",
}: PaginationProps) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-4 py-3 text-sm ${className}`}>
      <span className="text-slate-400">
        {total === 0 ? `0 ${itemLabel}` : `${from}-${to} de ${total}`}
      </span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={disabled || page <= 1}
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Anterior
        </button>
        <span className="text-sm text-slate-300">Página {page} de {pageCount}</span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(pageCount, page + 1))}
          disabled={disabled || page >= pageCount}
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Siguiente
        </button>
      </div>
    </div>
  );
}
