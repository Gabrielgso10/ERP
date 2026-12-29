import { requirePermission } from "@/server/auth";
import { cashFlow, paidByCategory } from "@/server/finance";
import { Card, PageHeader, cx } from "@/components/ui";
import { BarList, PeriodFilter } from "@/components/period-filter";
import { formatMoney, todayISO } from "@/lib/format";
import { formatDayMonth, monthEnd, resolvePeriod, sumBy } from "@/lib/finance";
import { FinanceTabs } from "../tabs";

export const metadata = { title: "Fluxo de caixa" };

export default async function CashFlowPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; de?: string; ate?: string; vazios?: string }>;
}) {
  const session = await requirePermission("financeiro");
  const sp = await searchParams;
  const period = resolvePeriod(sp, "mes");
  const { from, preset } = period;
  // No fluxo, "este mês" vai até o fim do mês para mostrar o que ainda vai vencer.
  const to = preset === "mes" ? monthEnd(period.to) : period.to;
  const today = todayISO();
  const [rows, expenses] = await Promise.all([
    cashFlow(session.companyId, from, to),
    paidByCategory(session.companyId, "pagar", from, to),
  ]);
  const showEmpty = sp.vazios === "1";
  const visible = rows.filter(
    (r) => showEmpty || r.salesCents || r.receivedCents || r.paidCents || r.toReceiveCents || r.toPayCents || r.date === today,
  );

  const sales = sumBy(rows, (r) => r.salesCents);
  const received = sumBy(rows, (r) => r.receivedCents);
  const paid = sumBy(rows, (r) => r.paidCents);
  const toReceive = sumBy(rows, (r) => r.toReceiveCents);
  const toPay = sumBy(rows, (r) => r.toPayCents);
  const result = sales + received - paid;
  const projected = result + toReceive - toPay;

  return (
    <>
      <PageHeader title="Financeiro" />
      <FinanceTabs active="fluxo" />
      <PeriodFilter basePath="/financeiro/fluxo" from={from} to={to} preset={preset} keep={{ vazios: sp.vazios }} />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-sm text-slate-500">Entradas</p>
          <p className="text-2xl font-semibold text-success-700">{formatMoney(sales + received)}</p>
          <p className="text-xs text-slate-500">
            Vendas {formatMoney(sales)} · contas recebidas {formatMoney(received)}
          </p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Saídas (contas pagas)</p>
          <p className="text-2xl font-semibold text-red-600">{formatMoney(paid)}</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Resultado do período</p>
          <p className={cx("text-2xl font-semibold", result < 0 && "text-red-600")}>{formatMoney(result)}</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Previsto com contas em aberto</p>
          <p className={cx("text-2xl font-semibold", projected < 0 && "text-red-600")}>{formatMoney(projected)}</p>
          <p className="text-xs text-slate-500">
            + {formatMoney(toReceive)} a receber · − {formatMoney(toPay)} a pagar
          </p>
        </Card>
      </div>

      <div className="grid gap-6">
        <div className="table-card">
          <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Dia</th>
                <th className="px-3 py-2">Vendas</th>
                <th className="px-3 py-2">Recebido</th>
                <th className="px-3 py-2">Pago</th>
                <th className="px-3 py-2">Saldo do dia</th>
                <th className="px-3 py-2">Acumulado</th>
                <th className="px-3 py-2 text-slate-400">A receber</th>
                <th className="px-3 py-2 text-slate-400">A pagar</th>
                <th className="px-3 py-2 text-slate-400">Previsto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((r) => (
                <tr key={r.date} className={cx(r.date === today && "bg-emerald-50/50", r.date > today && "text-slate-500")}>
                  <td data-main className="px-3 py-1.5 text-left whitespace-nowrap">
                    {formatDayMonth(r.date)}
                    {r.date === today && <span className="ml-1 text-xs text-emerald-700">hoje</span>}
                  </td>
                  <td data-label="Vendas" className="px-3 py-1.5">{r.salesCents ? formatMoney(r.salesCents) : "—"}</td>
                  <td data-label="Recebido" className="px-3 py-1.5">{r.receivedCents ? formatMoney(r.receivedCents) : "—"}</td>
                  <td data-label="Pago" className="px-3 py-1.5 text-red-600">{r.paidCents ? formatMoney(r.paidCents) : "—"}</td>
                  <td data-label="Saldo do dia" className={cx("px-3 py-1.5 font-medium", r.netCents < 0 && "text-red-600")}>{formatMoney(r.netCents)}</td>
                  <td data-label="Acumulado" className={cx("px-3 py-1.5", r.balanceCents < 0 && "text-red-600")}>{formatMoney(r.balanceCents)}</td>
                  <td data-label="A receber" className="px-3 py-1.5 text-slate-500">{r.toReceiveCents ? formatMoney(r.toReceiveCents) : "—"}</td>
                  <td data-label="A pagar" className="px-3 py-1.5 text-slate-500">{r.toPayCents ? formatMoney(r.toPayCents) : "—"}</td>
                  <td data-label="Previsto" className={cx("px-3 py-1.5 text-slate-500", r.projectedBalanceCents < 0 && "text-red-500")}>
                    {formatMoney(r.projectedBalanceCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
            {showEmpty ? (
              <a href={`/financeiro/fluxo?de=${from}&ate=${to}`} className="underline">Esconder dias sem movimento</a>
            ) : (
              <a href={`/financeiro/fluxo?de=${from}&ate=${to}&vazios=1`} className="underline">Mostrar todos os dias</a>
            )}
            {" · "}Contas atrasadas entram na previsão de hoje. Venda no crediário entra quando a parcela é recebida. Sangria e suprimento do caixa não contam (só mudam o dinheiro de lugar).
          </p>
        </div>
        <Card className="max-w-2xl">
          <h2 className="mb-3 font-semibold">Despesas por categoria</h2>
          {expenses.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma conta paga no período.</p>
          ) : (
            <BarList rows={expenses.map((e) => ({ label: e.category, value: e.totalCents }))} format={formatMoney} />
          )}
        </Card>
      </div>
    </>
  );
}
