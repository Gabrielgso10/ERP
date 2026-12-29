import { Card } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { PAYMENT_METHODS, SALE_METHODS } from "@/lib/sales";
import type { CashSummary } from "@/server/cash";

export function CashSummaryCards({ summary, counted }: { summary: CashSummary; counted?: number | null }) {
  const diff = counted == null ? null : counted - summary.expectedCashCents;
  const received = PAYMENT_METHODS.filter((m) => summary.installmentsByMethod[m.value]);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <h2 className="mb-3 font-semibold">Vendas</h2>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Quantidade</dt>
            <dd>{summary.salesCount}</dd>
          </div>
          <div className="flex justify-between font-medium">
            <dt>Total vendido</dt>
            <dd>{formatMoney(summary.salesTotalCents)}</dd>
          </div>
          {SALE_METHODS.map((m) => {
            const v = summary.byMethod[m.value] ?? 0;
            const shown = m.value === "dinheiro" ? v - summary.changeCents : v;
            if (!v) return null;
            return (
              <div key={m.value} className="flex justify-between text-slate-600">
                <dt>{m.label}{m.value === "dinheiro" && summary.changeCents > 0 ? " (já sem troco)" : ""}</dt>
                <dd>{formatMoney(shown)}</dd>
              </div>
            );
          })}
        </dl>
        {received.length > 0 && (
          <>
            <h3 className="mt-4 mb-1 text-sm font-semibold">Parcelas do crediário recebidas</h3>
            <dl className="space-y-1 text-sm text-slate-600">
              {received.map((m) => (
                <div key={m.value} className="flex justify-between">
                  <dt>{m.label}</dt>
                  <dd>{formatMoney(summary.installmentsByMethod[m.value])}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </Card>
      <Card>
        <h2 className="mb-3 font-semibold">Dinheiro na gaveta</h2>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Abertura</dt>
            <dd>{formatMoney(summary.openingCents)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>+ Vendas em dinheiro</dt>
            <dd>{formatMoney((summary.byMethod.dinheiro ?? 0) - summary.changeCents)}</dd>
          </div>
          {(summary.installmentsByMethod.dinheiro ?? 0) > 0 && (
            <div className="flex justify-between">
              <dt>+ Parcelas em dinheiro</dt>
              <dd>{formatMoney(summary.installmentsByMethod.dinheiro)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt>+ Suprimentos</dt>
            <dd>{formatMoney(summary.suprimentosCents)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>- Sangrias</dt>
            <dd>{formatMoney(summary.sangriasCents)}</dd>
          </div>
          <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
            <dt>Esperado</dt>
            <dd>{formatMoney(summary.expectedCashCents)}</dd>
          </div>
          {counted != null && (
            <>
              <div className="flex justify-between">
                <dt>Contado</dt>
                <dd>{formatMoney(counted)}</dd>
              </div>
              <div className={`flex justify-between font-semibold ${diff === 0 ? "text-success-700" : "text-red-600"}`}>
                <dt>{diff! > 0 ? "Sobra" : diff! < 0 ? "Falta" : "Diferença"}</dt>
                <dd>{formatMoney(Math.abs(diff!))}</dd>
              </div>
            </>
          )}
        </dl>
      </Card>
    </div>
  );
}
