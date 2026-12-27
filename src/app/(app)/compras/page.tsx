import Link from "next/link";
import { requirePermission } from "@/server/auth";
import { countPurchases, listPurchases } from "@/server/purchases";
import { countLowStock } from "@/server/stock";
import { ButtonLink, EmptyState, PageHeader, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { SearchBox } from "@/components/search-box";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { formatMoney } from "@/lib/format";
import { formatDate } from "@/lib/finance";
import type { PurchaseStatus } from "@/db/schema";
import { PurchaseStatusPill } from "./status";

export const metadata = { title: "Compras" };

const FILTERS = [
  { value: "aberto", label: "Aguardando entrega" },
  { value: "recebido", label: "Recebidas" },
  { value: "cancelado", label: "Canceladas" },
  { value: "todas", label: "Todas" },
] as const;

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; pagina?: string }> }) {
  const session = await requirePermission("compras");
  const sp = await searchParams;
  const status = (FILTERS.find((f) => f.value === sp.status)?.value ?? "todas") as PurchaseStatus | "todas";
  const page = pageNumber(sp.pagina);
  const filter = { status: status === "todas" ? undefined : status, q: sp.q };
  const [rows, total, low] = await Promise.all([
    listPurchases(session.companyId, filter, pageWindow(page)),
    countPurchases(session.companyId, filter),
    countLowStock(session.companyId),
  ]);

  return (
    <>
      <PageHeader
        title="Compras"
        actions={
          <>
            {low > 0 && (
              <ButtonLink href="/compras/nova?sugestao=1" variant="secondary">
                Comprar o que está acabando ({low})
              </ButtonLink>
            )}
            <ButtonLink href="/compras/importar" variant="secondary">
              Importar XML da nota
            </ButtonLink>
            <ButtonLink href="/compras/nova">Novo pedido</ButtonLink>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={`/compras?status=${f.value}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`}
            className={cx(
              "tap rounded-full border px-3 py-1 text-sm",
              status === f.value ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {f.label}
          </Link>
        ))}
      </div>
      <SearchBox q={sp.q} placeholder="Buscar por fornecedor, produto, nº do pedido ou da nota" />
      {rows.length === 0 ? (
        <EmptyState>
          Nenhuma compra com esse filtro.{" "}
          <Link href="/compras/nova" className="text-emerald-700 underline">
            Fazer um pedido
          </Link>
        </EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nº</th>
                <th className="px-4 py-2">Pedido</th>
                <th className="px-4 py-2">Fornecedor</th>
                <th className="px-4 py-2">Itens</th>
                <th className="px-4 py-2">Entrega</th>
                <th className="px-4 py-2 text-right">Total</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td data-main className="px-4 py-2">
                    <RowLink href={`/compras/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                      {r.number}
                    </RowLink>
                  </td>
                  <td data-label="Pedido" className="px-4 py-2">{formatDate(r.orderDate)}</td>
                  <td data-label="Fornecedor" className="px-4 py-2">{r.supplierName ?? "—"}</td>
                  <td data-label="Itens" className="px-4 py-2">{r.itemCount}</td>
                  <td data-label="Entrega" className="px-4 py-2">
                    {r.receivedDate ? formatDate(r.receivedDate) : r.expectedDate ? `prev. ${formatDate(r.expectedDate)}` : "—"}
                  </td>
                  <td data-label="Total" className="px-4 py-2 text-right">{formatMoney(r.totalCents)}</td>
                  <td data-label="Situação" className="px-4 py-2">
                    <PurchaseStatusPill status={r.status} received={!!r.receivedDate} closed={r.balanceClosed} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/compras" params={{ status: filter.status, q: sp.q }} page={page} total={total} />
        </>
      )}
    </>
  );
}
