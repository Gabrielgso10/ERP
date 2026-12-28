import { requirePermission } from "@/server/auth";
import { getProduct } from "@/server/products";
import { countMovements, listMovements, type MovementFilter } from "@/server/stock";
import { LookupField } from "@/components/combobox";
import { Pagination } from "@/components/pagination";
import { PeriodFilter } from "@/components/period-filter";
import { EmptyState, PageHeader, Select } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { dayRange, formatDateTime, formatMoney } from "@/lib/format";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { Qty } from "@/components/quantity";
import { resolvePeriod } from "@/lib/finance";
import { STOCK_REASON_LABEL, type StockReasonValue } from "@/lib/stock";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/ids";
import { SignedQty, StockTabs } from "../tabs";

export const metadata = { title: "Movimentações de estoque" };

export default async function MovementsPage({
  searchParams,
}: {
  searchParams: Promise<{ produto?: string; motivo?: string; periodo?: string; de?: string; ate?: string; pagina?: string }>;
}) {
  const session = await requirePermission("estoque");
  const sp = await searchParams;
  const costs = can(session, "custos");
  const { from, to, preset } = resolvePeriod(sp, "mes");
  const productId = sp.produto && isUuid(sp.produto) ? sp.produto : undefined;
  const reason = sp.motivo && sp.motivo in STOCK_REASON_LABEL ? (sp.motivo as StockReasonValue) : undefined;
  const page = pageNumber(sp.pagina);
  const filter: MovementFilter = { productId, reason, from: dayRange(from)!.from, to: dayRange(to)!.to };
  const [rows, total, product] = await Promise.all([
    listMovements(session.companyId, filter, pageWindow(page)),
    countMovements(session.companyId, filter),
    productId ? getProduct(session.companyId, productId) : null,
  ]);
  const productName = product?.name;

  return (
    <>
      <PageHeader title={productName ? `Movimentações: ${productName}` : "Movimentações de estoque"} />
      <StockTabs active="movimentacoes" />
      <PeriodFilter basePath="/estoque/movimentacoes" from={from} to={to} preset={preset} keep={{ produto: productId, motivo: reason }}>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Produto</span>
          <LookupField key={productId ?? ""} name="produto" kind="produtos" initial={product && { id: product.id, name: product.name }} placeholder="Todos" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Motivo</span>
          <Select name="motivo" defaultValue={reason ?? ""}>
            <option value="">Todos</option>
            {Object.entries(STOCK_REASON_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </label>
      </PeriodFilter>
      {rows.length === 0 ? (
        <EmptyState>Nenhuma movimentação no período.</EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Quando</th>
                <th className="px-4 py-2">Produto</th>
                <th className="px-4 py-2">Motivo</th>
                <th className="px-4 py-2 text-right">Quantidade</th>
                <th className="px-4 py-2 text-right">Saldo depois</th>
                {costs && <th className="px-4 py-2 text-right">Custo unit.</th>}
                <th className="px-4 py-2">Origem / observação</th>
                <th className="px-4 py-2">Quem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-main className="px-4 py-2 whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                  <td data-label="Produto" className="px-4 py-2">
                    <RowLink href={`/estoque/movimentacoes?produto=${r.productId}`} className="hover:underline">
                      {r.productName}
                    </RowLink>
                  </td>
                  <td data-label="Motivo" className="px-4 py-2">{STOCK_REASON_LABEL[r.reason]}</td>
                  <td data-label="Quantidade" className="px-4 py-2 text-right whitespace-nowrap">
                    <SignedQty value={r.quantity} unit={r.unit} />
                  </td>
                  <td data-label="Saldo depois" className="px-4 py-2 text-right whitespace-nowrap">{r.balanceAfter != null ? <Qty value={r.balanceAfter} unit={r.unit} /> : "—"}</td>
                  {costs && (
                    <td data-label="Custo unit." className="px-4 py-2 text-right whitespace-nowrap">
                      {r.unitCostCents != null ? formatMoney(r.unitCostCents) : "—"}
                      {r.unitCostCents != null && <span className="text-xs text-slate-500"> / {r.unit}</span>}
                    </td>
                  )}
                  <td data-label="Origem / observação" className="px-4 py-2 text-slate-600">
                    {r.saleId && (
                      <MaybeLink on={can(session, "faturamento")} href={`/vendas/${r.saleId}`}>
                        Venda nº {r.saleNumber}
                      </MaybeLink>
                    )}
                    {r.purchaseId && (
                      <MaybeLink on={can(session, "compras")} href={`/compras/${r.purchaseId}`}>
                        Compra nº {r.purchaseNumber}
                      </MaybeLink>
                    )}
                    {r.productionId && (
                      <MaybeLink on={can(session, "producao")} href={`/producao/${r.productionId}`}>
                        Produção nº {r.productionNumber}
                      </MaybeLink>
                    )}
                    {r.notes && <span className="block text-xs">{r.notes}</span>}
                  </td>
                  <td data-label="Quem" className="px-4 py-2 text-slate-600">{r.userName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/estoque/movimentacoes" params={{ produto: productId, motivo: reason, ...(preset ? { periodo: preset } : { de: from, ate: to }) }} page={page} total={total} />
        </>
      )}
    </>
  );
}

/** Origem da movimentação: vira link só para quem pode abrir a tela. */
function MaybeLink({ on, href, children }: { on: boolean; href: string; children: React.ReactNode }) {
  if (!on) return <span>{children}</span>;
  return (
    <RowLink href={href} className="text-emerald-700 hover:underline">
      {children}
    </RowLink>
  );
}
