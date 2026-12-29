import Link from "next/link";
import { requirePermission } from "@/server/auth";
import { creditSummary, installmentsTotals, listInstallments, type CreditFilter } from "@/server/credit";
import { Card, EmptyState, Input, PageHeader, cx } from "@/components/ui";
import { Pagination } from "@/components/pagination";
import { RowLink } from "@/components/row-link";
import { financeStatus, formatDate } from "@/lib/finance";
import { formatMoney } from "@/lib/format";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { StatusPill } from "../financeiro/tabs";

export const metadata = { title: "Crediário" };

const SITUATIONS = [
  { value: "abertas", label: "Em aberto" },
  { value: "atrasadas", label: "Atrasadas" },
  { value: "recebidas", label: "Recebidas" },
] as const;

/** Só a permissão: com o módulo desligado ainda é preciso receber o que ficou em aberto. */
export default async function CreditPage({ searchParams }: { searchParams: Promise<{ situacao?: string; q?: string; pagina?: string }> }) {
  const session = await requirePermission("crediario");
  const sp = await searchParams;
  const situation = SITUATIONS.find((x) => x.value === sp.situacao)?.value ?? "abertas";
  const filter: CreditFilter = { situation, q: sp.q };
  const page = pageNumber(sp.pagina);
  const [summary, rows, totals] = await Promise.all([
    creditSummary(session.companyId),
    listInstallments(session.companyId, filter, pageWindow(page)),
    installmentsTotals(session.companyId, filter),
  ]);
  const received = situation === "recebidas";

  return (
    <>
      <PageHeader title="Crediário" />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-sm text-slate-500">Atrasado</p>
          <p className={cx("text-2xl font-semibold", summary.overdueCents > 0 && "text-red-600")}>{formatMoney(summary.overdueCents)}</p>
          <p className="text-xs text-slate-500">{summary.overdueCustomers} cliente(s)</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Vence até 7 dias</p>
          <p className="text-2xl font-semibold">{formatMoney(summary.next7Cents)}</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Total em aberto</p>
          <p className="text-2xl font-semibold">{formatMoney(summary.openCents)}</p>
        </Card>
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {SITUATIONS.map((x) => (
          <Link
            key={x.value}
            href={`/crediario?${new URLSearchParams({ situacao: x.value, ...(sp.q ? { q: sp.q } : {}) })}`}
            className={cx(
              "tap rounded-full border px-3 py-1 text-sm",
              situation === x.value ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {x.label}
          </Link>
        ))}
      </div>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="situacao" value={situation} />
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Cliente ou nº da venda</span>
          <Input name="q" key={sp.q} defaultValue={sp.q ?? ""} />
        </label>
        <button className="btn-secondary">Buscar</button>
      </form>

      {rows.length === 0 ? (
        <EmptyState>
          {sp.q || situation !== "abertas" ? "Nenhuma parcela com esse filtro." : "Nenhuma parcela em aberto. No PDV, escolha o cliente e use o pagamento “Crediário” para vender parcelado."}
        </EmptyState>
      ) : (
        <>
          <div className="table-card">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2">Cliente</th>
                  <th className="px-4 py-2">Venda</th>
                  <th className="px-4 py-2">Parcela</th>
                  <th className="px-4 py-2">{received ? "Recebida em" : "Vencimento"}</th>
                  <th className="px-4 py-2 text-right">Valor</th>
                  <th className="px-4 py-2">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(({ entry: e, customerName, saleNumber }) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td data-main className="px-4 py-2">
                      {e.customerId ? (
                        <RowLink href={`/crediario/${e.customerId}`} className="font-medium text-emerald-700 hover:underline">
                          {customerName}
                        </RowLink>
                      ) : (
                        "Cliente excluído"
                      )}
                    </td>
                    <td data-label="Venda" className="px-4 py-2">nº {saleNumber}</td>
                    <td data-label="Parcela" className="px-4 py-2">
                      {e.installment}/{e.installments}
                    </td>
                    <td data-label={received ? "Recebida em" : "Vencimento"} className="px-4 py-2 whitespace-nowrap">
                      {formatDate(received ? e.paidDate : e.dueDate)}
                    </td>
                    <td data-label="Valor" className="px-4 py-2 text-right whitespace-nowrap tabular-nums">
                      {formatMoney(received ? (e.paidAmountCents ?? 0) : e.amountCents)}
                    </td>
                    <td data-label="Situação" className="px-4 py-2">
                      <StatusPill status={financeStatus(e)} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-medium">
                <tr>
                  <td className="px-4 py-2" colSpan={4}>
                    {totals.count} parcela(s) no filtro
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatMoney(totals.totalCents)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <Pagination basePath="/crediario" params={{ situacao: situation, q: sp.q }} page={page} total={totals.count} />
        </>
      )}
    </>
  );
}
