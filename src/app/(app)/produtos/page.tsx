import { getCurrentCompany, requirePermission } from "@/server/auth";
import { companyTerms } from "@/lib/segments";
import { countProducts, listProducts } from "@/server/products";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { ScanToSearch } from "@/components/scan-to-search";
import { SearchBox } from "@/components/search-box";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { Qty } from "@/components/quantity";
import { formatMoney } from "@/lib/format";
import { can, canSeeAllProducts } from "@/lib/permissions";
import { formatPct, isLowStock, margin } from "@/lib/stock";

export const metadata = { title: "Produtos" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string }> }) {
  const session = await requirePermission("consulta");
  const t = companyTerms(await getCurrentCompany());
  const { q, pagina } = await searchParams;
  const page = pageNumber(pagina);
  const onlyForSale = !canSeeAllProducts(session);
  const [rows, total] = await Promise.all([
    listProducts(session.companyId, q, onlyForSale, pageWindow(page)),
    countProducts(session.companyId, q, onlyForSale),
  ]);
  const costs = can(session, "custos");

  return (
    <>
      <PageHeader title={t.produtos} actions={can(session, "produtos") ? <ButtonLink href="/produtos/novo">Novo produto</ButtonLink> : undefined} />
      <ScanToSearch />
      <SearchBox q={q} placeholder="Buscar por nome, categoria, código ou código de barras" />
      {rows.length === 0 ? (
        <EmptyState>{q ? "Nenhum produto encontrado." : "Nenhum produto cadastrado ainda."}</EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="hidden px-4 py-2 sm:table-cell">Categoria</th>
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2 text-right">Preço</th>
                {costs && <th className="px-4 py-2 text-right">Lucro bruto</th>}
                {costs && <th className="px-4 py-2 text-right">Margem</th>}
                <th className="px-4 py-2 text-right">Estoque</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const low = isLowStock(r);
                const mg = costs && r.sellable ? margin(r.priceCents, r.costCents) : null;
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td data-main className="px-4 py-2">
                      <RowLink href={`/produtos/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                        {r.name}
                      </RowLink>
                      {!r.sellable && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">insumo</span>}
                    </td>
                    <td data-label="Categoria" className="px-4 py-2 text-slate-600">{r.category ?? ""}</td>
                    <td data-label="Código" className="px-4 py-2">{r.sku ?? r.barcode}</td>
                    <td data-label="Preço" className="px-4 py-2 text-right whitespace-nowrap">
                      {r.sellable ? formatMoney(r.priceCents) : "—"}
                      {r.sellable && <span className="text-xs text-slate-500"> / {r.unit}</span>}
                    </td>
                    {costs && (
                      <>
                        <td data-label="Lucro bruto" className="px-4 py-2 text-right">
                          {mg && <span className={mg.profitCents < 0 ? "font-medium text-red-700" : ""}>
                            {mg.profitCents < 0 && "Prejuízo "}{formatMoney(mg.profitCents)} / {r.unit}
                          </span>}
                        </td>
                        <td data-label="Margem" className="px-4 py-2 text-right text-slate-600">{mg && formatPct(mg.marginPct)}</td>
                      </>
                    )}
                    <td data-label="Estoque" className={`px-4 py-2 text-right ${low ? "font-medium text-red-600" : ""}`}>
                      <Qty value={r.stockQty} unit={r.unit} />
                    </td>
                    <td data-label="Situação" className="px-4 py-2">
                      <Badge active={r.active} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/produtos" params={{ q }} page={page} total={total} />
        </>
      )}
    </>
  );
}
