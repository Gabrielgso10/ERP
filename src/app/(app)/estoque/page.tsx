import Link from "next/link";
import { redirect } from "next/navigation";
import { requireModule } from "@/server/modules";
import { IdleDays } from "./idle-days";
import { stockPosition, stockTotals, type StockFilter } from "@/server/stock";
import { categorySuggestions } from "@/server/setup";
import { ButtonLink, Card, EmptyState, Input, PageHeader, Select, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { pageCount, pageHref, pageNumber, pageWindow } from "@/lib/pagination";
import { Qty } from "@/components/quantity";
import { ScanToSearch } from "@/components/scan-to-search";
import { formatMoney, todayISO } from "@/lib/format";
import { can } from "@/lib/permissions";
import { hasModule } from "@/lib/segments";
import { isLowStock, lineCents, toMilli } from "@/lib/stock";
import { StockTabs } from "./tabs";

export const metadata = { title: "Estoque" };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ q?: string; categoria?: string; situacao?: string; tipo?: string; pagina?: string }> }) {
  const { session, company } = await requireModule("produtos", "estoque");
  const sp = await searchParams;
  const filter: StockFilter = {
    q: sp.q,
    today: todayISO(),
    idleDays: company.idleStockDays,
    costs: can(session, "custos"),
    category: sp.categoria || undefined,
    situacao: sp.situacao === "baixo" || sp.situacao === "zerado" || sp.situacao === "parado" || sp.situacao === "desconhecido" ? sp.situacao : "todos",
    tipo: sp.tipo === "venda" || sp.tipo === "insumo" ? sp.tipo : "todos",
  };
  const page = pageNumber(sp.pagina);
  const [rows, totals, categories] = await Promise.all([
    stockPosition(session.companyId, filter, pageWindow(page)),
    stockTotals(session.companyId, filter),
    categorySuggestions(session.companyId, "produto"),
  ]);
  const params = { q: sp.q, categoria: sp.categoria, situacao: sp.situacao, tipo: sp.tipo };
  // Alterar o prazo da empresa pode eliminar a página que estava aberta.
  const lastPage = pageCount(totals.count);
  if (page > lastPage) redirect(pageHref("/estoque", params, lastPage));
  const { low, zero } = totals;
  const compras = hasModule(company, "compras") && can(session, "compras");
  const costs = filter.costs;

  return (
    <>
      <PageHeader
        title="Estoque"
        actions={
          compras && (
            <ButtonLink href="/compras/nova?sugestao=1" variant="secondary">
              Comprar o que está acabando
            </ButtonLink>
          )
        }
      />
      <StockTabs active="posicao" />
      <ScanToSearch />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-sm text-slate-500">{costs ? (filter.situacao === "parado" ? "Saldo atual pelo custo médio" : "Valor em estoque (pelo custo)") : "Produtos no filtro"}</p>
          <p className="text-2xl font-semibold">{costs ? formatMoney(totals.valueCents) : totals.count}</p>
          {costs && <p className="text-xs text-slate-500">{totals.count} produto(s) no filtro</p>}
        </Card>
        <Link href="/estoque?situacao=baixo">
          <Card className="transition hover:border-emerald-400">
            <p className="text-sm text-slate-500">No estoque mínimo ou abaixo</p>
            <p className={cx("text-2xl font-semibold", low > 0 && "text-red-600")}>{low}</p>
          </Card>
        </Link>
        <Link href="/estoque?situacao=zerado">
          <Card className="transition hover:border-emerald-400">
            <p className="text-sm text-slate-500">Zerados ou negativos</p>
            <p className={cx("text-2xl font-semibold", zero > 0 && "text-red-600")}>{zero}</p>
          </Card>
        </Link>
      </div>
      <form key={JSON.stringify(params)} className="mb-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Buscar</span>
          <Input name="q" defaultValue={sp.q ?? ""} placeholder="Nome ou código" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Categoria</span>
          <Select name="categoria" defaultValue={filter.category ?? ""}>
            <option value="">Todas</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Tipo</span>
          <Select name="tipo" defaultValue={filter.tipo}>
            <option value="todos">Todos</option>
            <option value="venda">Produtos de venda</option>
            <option value="insumo">Insumos</option>
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Situação</span>
          <Select name="situacao" defaultValue={filter.situacao}>
            <option value="todos">Todos</option>
            <option value="parado">Parado · {company.idleStockDays} dias ou mais sem saída</option>
            <option value="desconhecido">Histórico insuficiente</option>
            <option value="baixo">No mínimo ou abaixo</option>
            <option value="zerado">Zerados</option>
          </Select>
        </label>
        <button className="btn-secondary">Filtrar</button>
      </form>
      {(filter.situacao === "parado" || filter.situacao === "desconhecido") && (
        <div className="mb-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
          <p>Estoque parado tem saldo positivo e pelo menos {company.idleStockDays} dias desde a última venda ou consumo em produção.
            Sem saída, contamos da primeira entrada registrada. Estornos não contam. Usamos a data de Brasília.</p>
          <p className="mt-1">Mesmo após zerar o estoque, a reposição mantém a contagem de dias sem saída.
            Os itens atuais podem ter chegado ontem.</p>
          <p className="mt-1">Quando faltam registros confiáveis, o saldo fica em <Link className="underline" href="/estoque?situacao=desconhecido">Histórico insuficiente</Link>.</p>
          {can(session, "configuracoes") && <IdleDays days={company.idleStockDays} />}
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState>Nenhum produto com esse filtro.</EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Produto</th>
                <th className="hidden px-4 py-2 sm:table-cell">Categoria</th>
                <th className="px-4 py-2 text-right">Estoque</th>
                <th className="px-4 py-2 text-right">Mínimo</th>
                {costs && <th className="px-4 py-2 text-right">Custo médio</th>}
                {costs && <th className="px-4 py-2 text-right">Valor</th>}
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const lowRow = isLowStock(r);
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td data-main className="px-4 py-2">
                      <RowLink href={`/produtos/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                        {r.name}
                      </RowLink>
                      {filter.situacao === "parado" && (
                        <p className="mt-1 text-xs text-slate-600">{r.days} {r.days === 1 ? "dia" : "dias"} desde a {r.sinceEntry ? "primeira entrada" : "última saída"}</p>
                      )}
                      {!r.sellable && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">insumo</span>}
                    </td>
                    <td data-label="Categoria" className="px-4 py-2 text-slate-600">{r.category}</td>
                    <td data-label="Estoque" className={cx("px-4 py-2 text-right", lowRow && "font-medium text-red-600")}>
                      <Qty value={r.stockQty} unit={r.unit} />
                    </td>
                    <td data-label="Mínimo" className="px-4 py-2 text-right text-slate-600">{Number(r.minStock) > 0 ? <Qty value={r.minStock} unit={r.unit} /> : "—"}</td>
                    {costs && (
                      <td data-label="Custo médio" className="px-4 py-2 text-right whitespace-nowrap">
                        {formatMoney(r.costCents)}
                        <span className="text-xs text-slate-500"> / {r.unit}</span>
                      </td>
                    )}
                    {costs && <td data-label="Valor" className="px-4 py-2 text-right">{toMilli(r.stockQty) > 0 ? formatMoney(lineCents(r.stockQty, r.costCents)) : "—"}</td>}
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      <RowLink href={`/estoque/movimentacoes?produto=${r.id}`} className="text-slate-500 hover:underline">
                        histórico
                      </RowLink>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/estoque" params={params} page={page} total={totals.count} />
        </>
      )}
    </>
  );
}
