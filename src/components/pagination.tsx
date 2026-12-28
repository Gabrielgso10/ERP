import Link from "next/link";
import { PAGE_SIZE, pageCount, pageHref } from "@/lib/pagination";

/** Rodapé das listagens longas. Não aparece quando tudo cabe em uma página. */
export function Pagination({
  basePath,
  params,
  page,
  total,
  size = PAGE_SIZE,
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  page: number;
  total: number;
  size?: number;
}) {
  const pages = pageCount(total, size);
  if (pages === 1 && page === 1) return null;
  const first = (page - 1) * size + 1;
  const last = Math.min(page * size, total);
  return (
    <nav aria-label="Páginas" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600 print:hidden">
      <p className="tabular-nums">
        {first.toLocaleString("pt-BR")} a {last.toLocaleString("pt-BR")} de {total.toLocaleString("pt-BR")}
      </p>
      <div className="flex gap-2">
        {page > 1 && (
          <Link href={pageHref(basePath, params, Math.min(page - 1, pages))} rel="prev" prefetch={false} className="btn-secondary">
            Anterior
          </Link>
        )}
        {page < pages && (
          <Link href={pageHref(basePath, params, page + 1)} rel="next" prefetch={false} className="btn-secondary">
            Próxima
          </Link>
        )}
      </div>
    </nav>
  );
}
