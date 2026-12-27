import Link from "next/link";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { companyTerms } from "@/lib/segments";
import { listProducts } from "@/server/products";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { ScanToSearch } from "@/components/scan-to-search";
import { SearchBox } from "@/components/search-box";
import { Qty } from "@/components/quantity";
import { formatMoney } from "@/lib/format";
import { can, canSeeAllProducts } from "@/lib/permissions";
import { formatPct, isLowStock, margin } from "@/lib/stock";

export const metadata = { title: "Produtos" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requirePermission("consulta");
  const t = companyTerms(await getCurrentCompany());
  const { q } = await searchParams;
  const rows = await listProducts(session.companyId, q, !canSeeAllProducts(session));
  const costs = can(session, "custos");

  return (
    <>
      <PageHeader title={t.produtos} actions={can(session, "produtos") ? <ButtonLink href="/produtos/novo">Novo produto</ButtonLink> : undefined} />
      <ScanToSearch />
      <SearchBox q={q} placeholder="Buscar por nome, categoria, código ou código de barras" />
      {rows.length === 0 ? (
        <EmptyState>{q ? "Nenhum produto encontrado." : "Nenhum produto cadastrado ainda."}</EmptyState>
      ) : (
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="hidden px-4 py-2 sm:table-cell">Categoria</th>
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2 text-right">Preço</th>
                {costs && <th className="px-4 py-2 text-right">Margem</th>}
                <th className="px-4 py-2 text-right">Estoque</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const low = isLowStock(r);
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2">
                      <Link href={`/produtos/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                        {r.name}
                      </Link>
                      {!r.sellable && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">insumo</span>}
                    </td>
                    <td className="hidden px-4 py-2 text-slate-600 sm:table-cell">{r.category ?? ""}</td>
                    <td className="px-4 py-2">{r.sku ?? r.barcode}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {r.sellable ? formatMoney(r.priceCents) : "—"}
                      {r.sellable && <span className="text-xs text-slate-500"> / {r.unit}</span>}
                    </td>
                    {costs && (
                      <td className="px-4 py-2 text-right text-slate-600">{r.sellable ? formatPct(margin(r.priceCents, r.costCents).marginPct) : ""}</td>
                    )}
                    <td className={`px-4 py-2 text-right ${low ? "font-medium text-red-600" : ""}`}>
                      <Qty value={r.stockQty} unit={r.unit} />
                    </td>
                    <td className="px-4 py-2">
                      <Badge active={r.active} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
