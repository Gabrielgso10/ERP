import Link from "next/link";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { companyTerms } from "@/lib/segments";
import { listProducts } from "@/server/products";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { formatMoney, formatQuantity } from "@/lib/format";

export const metadata = { title: "Produtos" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireSession();
  const t = companyTerms(await getCurrentCompany());
  const { q } = await searchParams;
  const rows = await listProducts(session.companyId, q);

  return (
    <>
      <PageHeader title={t.produtos} actions={<ButtonLink href="/produtos/novo">Novo produto</ButtonLink>} />
      <SearchBox q={q} placeholder="Buscar por nome, categoria, código ou código de barras" />
      {rows.length === 0 ? (
        <EmptyState>{q ? "Nenhum produto encontrado." : "Nenhum produto cadastrado ainda."}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">Categoria</th>
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2 text-right">Preço</th>
                <th className="px-4 py-2 text-right">Estoque</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const low = Number(r.minStock) > 0 && Number(r.stockQty) <= Number(r.minStock);
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2">
                      <Link href={`/produtos/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                        {r.name}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-slate-600">{r.category ?? ""}</td>
                    <td className="px-4 py-2">{r.sku ?? r.barcode}</td>
                    <td className="px-4 py-2 text-right">{formatMoney(r.priceCents)}</td>
                    <td className={`px-4 py-2 text-right ${low ? "font-medium text-red-600" : ""}`}>
                      {formatQuantity(r.stockQty)} {r.unit}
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
