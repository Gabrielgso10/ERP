import Link from "next/link";
import { requireSession } from "@/server/auth";
import { getCashSummary, getOpenCashRegister, listCashMovements, listClosedCashRegisters } from "@/server/cash";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/lib/format";
import { CashMovementForm, CloseCashForm, OpenCashForm } from "./cash-forms";
import { CashSummaryCards } from "./cash-summary";

export const metadata = { title: "Caixa" };

export default async function CashPage() {
  const session = await requireSession();
  const [register, history] = await Promise.all([
    getOpenCashRegister(session.companyId),
    listClosedCashRegisters(session.companyId, 15),
  ]);
  const [summary, movements] = register
    ? await Promise.all([getCashSummary(session.companyId, register.id), listCashMovements(session.companyId, register.id)])
    : [null, []];

  return (
    <>
      <PageHeader
        title="Caixa"
        actions={register && <ButtonLink href="/pdv">Ir para o PDV</ButtonLink>}
      />

      {!register ? (
        <Card className="mb-8">
          <h2 className="mb-1 font-semibold">Caixa fechado</h2>
          <p className="mb-4 text-sm text-slate-500">Abra o caixa para começar a vender.</p>
          <OpenCashForm />
        </Card>
      ) : (
        <div className="mb-8 space-y-4">
          <p className="text-sm text-slate-600">
            Caixa aberto em {formatDateTime(register.openedAt)} ·{" "}
            <Link href={`/vendas?caixa=${register.id}`} className="text-emerald-700 hover:underline">
              ver vendas deste caixa
            </Link>
          </p>
          <CashSummaryCards summary={summary!} />
          <Card>
            <h2 className="mb-3 font-semibold">Sangria e suprimento</h2>
            <CashMovementForm />
            {movements.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-100 text-sm">
                {movements.map((m) => (
                  <li key={m.id} className="flex justify-between py-2">
                    <span>
                      {formatDateTime(m.createdAt)} · {m.type === "sangria" ? "Sangria" : "Suprimento"}
                      {m.notes && <span className="text-slate-500"> · {m.notes}</span>}
                    </span>
                    <span className={m.type === "sangria" ? "text-red-600" : "text-emerald-700"}>
                      {m.type === "sangria" ? "-" : "+"} {formatMoney(m.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">Fechar caixa</h2>
            <CloseCashForm expected={formatMoney(summary!.expectedCashCents)} />
          </Card>
        </div>
      )}

      <h2 className="mb-3 text-lg font-semibold">Fechamentos anteriores</h2>
      {history.length === 0 ? (
        <EmptyState>Nenhum caixa fechado ainda.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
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
                    <td className="px-4 py-2">
                      <Link href={`/caixa/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                        {formatDateTime(r.openedAt)}
                      </Link>
                    </td>
                    <td className="px-4 py-2">{r.closedAt ? formatDateTime(r.closedAt) : ""}</td>
                    <td className="px-4 py-2 text-right">{formatMoney(r.expectedCashCents ?? 0)}</td>
                    <td className="px-4 py-2 text-right">{formatMoney(r.countedCashCents ?? 0)}</td>
                    <td className={`px-4 py-2 text-right ${diff === 0 ? "" : "font-medium text-red-600"}`}>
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
  );
}
