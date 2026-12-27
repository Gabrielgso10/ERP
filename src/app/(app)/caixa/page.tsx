import Link from "next/link";
import { requirePermission } from "@/server/auth";
import { getCashSummary, getOpenCashRegister, listCashMovements, listClosedCashRegisters } from "@/server/cash";
import { ButtonLink, Card, EmptyState, FormMessage, PageHeader } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { formatDateTime, formatMoney } from "@/lib/format";
import { CashMovementForm, CloseCashForm, OpenCashForm, UndoMovementButton } from "./cash-forms";
import { can, isManager } from "@/lib/permissions";
import { CashSummaryCards } from "./cash-summary";

export const metadata = { title: "Caixa" };

export default async function CashPage({ searchParams }: { searchParams: Promise<{ fechado?: string }> }) {
  const session = await requirePermission("caixa");
  const { fechado } = await searchParams;
  // Sem ver o faturamento o fechamento é "cego": a pessoa conta a gaveta sem saber o esperado.
  const money = can(session, "faturamento");
  const [register, history] = await Promise.all([
    getOpenCashRegister(session.companyId),
    money ? listClosedCashRegisters(session.companyId, 15) : [],
  ]);
  const [summary, movements] = register
    ? await Promise.all([money ? getCashSummary(session.companyId, register.id) : null, listCashMovements(session.companyId, register.id)])
    : [null, []];

  return (
    <>
      <PageHeader
        title="Caixa"
        actions={register && can(session, "vender") && <ButtonLink href="/pdv">Ir para o PDV</ButtonLink>}
      />

      {fechado && !register && (
        <div className="mb-4">
          <FormMessage ok message="Caixa fechado. A conferência ficou registrada para o responsável." />
        </div>
      )}
      {!register ? (
        <Card className="mb-8">
          <h2 className="mb-1 font-semibold">Caixa fechado</h2>
          <p className="mb-4 text-sm text-slate-500">Abra o caixa para começar a vender.</p>
          <OpenCashForm />
        </Card>
      ) : (
        <div className="mb-8 space-y-4">
          <p className="text-sm text-slate-600">
            Caixa aberto em {formatDateTime(register.openedAt)}
            {money && (
              <>
                {" · "}
                <Link href={`/vendas?caixa=${register.id}`} className="text-emerald-700 hover:underline">
                  ver vendas deste caixa
                </Link>
              </>
            )}
          </p>
          {summary && <CashSummaryCards summary={summary} />}
          <Card>
            <h2 className="mb-3 font-semibold">Sangria e suprimento</h2>
            <CashMovementForm />
            {movements.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-100 text-sm">
                {movements.map((m) => {
                  const label = `${m.type === "sangria" ? "a sangria" : "o suprimento"} de ${formatMoney(m.amountCents)}`;
                  const canUndo = !m.canceledAt && (isManager(session.role) || m.userId === session.userId);
                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className={m.canceledAt ? "text-slate-400 line-through" : ""}>
                        {formatDateTime(m.createdAt)} · {m.type === "sangria" ? "Sangria" : "Suprimento"}
                        {m.notes && <span className="text-slate-500"> · {m.notes}</span>}
                      </span>
                      <span className="flex items-center gap-3">
                        {m.canceledAt && <span className="text-xs text-slate-500">desfeito</span>}
                        {canUndo && <UndoMovementButton id={m.id} label={label} />}
                        <span
                          className={
                            m.canceledAt ? "text-slate-400 line-through" : m.type === "sangria" ? "text-red-600" : "text-success-700"
                          }
                        >
                          {m.type === "sangria" ? "-" : "+"} {formatMoney(m.amountCents)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">Fechar caixa</h2>
            <CloseCashForm expected={summary ? formatMoney(summary.expectedCashCents) : null} />
          </Card>
        </div>
      )}

      {money && (
        <>
          <h2 className="mb-3 text-lg font-semibold">Fechamentos anteriores</h2>
          {history.length === 0 ? (
            <EmptyState>Nenhum caixa fechado ainda.</EmptyState>
          ) : (
            <div className="table-card">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2">Abertura</th>
                    <th className="px-4 py-2">Fechamento</th>
                    <th className="px-4 py-2 text-right">Esperado</th>
                    <th className="px-4 py-2 text-right">Contado</th>
                    <th className="px-4 py-2 text-right">Diferença</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((r) => {
                    const diff = (r.countedCashCents ?? 0) - (r.expectedCashCents ?? 0);
                    return (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td data-main className="px-4 py-2">
                          <RowLink href={`/caixa/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                            {formatDateTime(r.openedAt)}
                          </RowLink>
                        </td>
                        <td data-label="Fechamento" className="px-4 py-2">{r.closedAt ? formatDateTime(r.closedAt) : ""}</td>
                        <td data-label="Esperado" className="px-4 py-2 text-right">{formatMoney(r.expectedCashCents ?? 0)}</td>
                        <td data-label="Contado" className="px-4 py-2 text-right">{formatMoney(r.countedCashCents ?? 0)}</td>
                        <td data-label="Diferença" className={`px-4 py-2 text-right ${diff === 0 ? "" : "font-medium text-red-600"}`}>
                          {diff > 0 ? "+" : diff < 0 ? "-" : ""}
                          {formatMoney(Math.abs(diff))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
