/** Linhas por página nas listagens: cabe em celular simples e ainda dá para varrer com os olhos. */
export const PAGE_SIZE = 50;

/** Página pedida em `?pagina=`: inteiro a partir de 1; qualquer outra coisa vira 1. */
export function pageNumber(raw: string | undefined): number {
  const n = raw && /^\d{1,6}$/.test(raw) ? Number(raw) : 1;
  return Math.max(1, n);
}

export function pageWindow(page: number, size = PAGE_SIZE) {
  return { limit: size, offset: (page - 1) * size };
}

export function pageCount(total: number, size = PAGE_SIZE) {
  return Math.max(1, Math.ceil(total / size));
}

/** Mesma tela em outra página, mantendo os filtros. A página 1 fica sem parâmetro. */
export function pageHref(basePath: string, params: Record<string, string | undefined>, page: number) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v && k !== "pagina") qs.set(k, v);
  if (page > 1) qs.set("pagina", String(page));
  const s = qs.toString();
  return s ? `${basePath}?${s}` : basePath;
}
