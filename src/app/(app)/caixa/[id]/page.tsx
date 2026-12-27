import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth";
import { getCashRegister, getCashSummary, listCashMovements } from "@/server/cash";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { CashSummaryCards } from "../cash-summary";

export const metadata = { title: "Fechamento de caixa" };

export default async function CashReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requirePermission("faturamento");
  const register = isUuid(id) ? await getCashRegister(session.companyId, id) : null;
  if (!register) notFound();
  const [summary, movements] = await Promise.all([
    getCashSummary(session.companyId, register.id),
    listCashMovements(session.companyId, register.id),
  ]);

  return (
    <>
      <PageHeader
        title={register.status === "open" ? "Caixa aberto" : "Fechamento de caixa"}
        actions={
          <ButtonLink href="/caixa" variant="secondary">
            Voltar
          </ButtonLink>
        }
      />
      <p className="mb-4 text-sm text-slate-600">
        Aberto em {formatDateTime(register.openedAt)}
        {register.closedAt && <> · fechado em {formatDateTime(register.closedAt)}</>} ·{" "}
        <Link href={`/vendas?caixa=${register.id}`} className="text-emerald-700 hover:underline">
          ver vendas
        </Link>
      </p>
      <CashSummaryCards summary={summary} counted={register.countedCashCents} />
      {register.notes && <p className="mt-4 text-sm text-slate-600">Observação: {register.notes}</p>}
      {movements.length > 0 && (
        <Card className="mt-4">
          <h2 className="mb-3 font-semibold">Sangrias e suprimentos</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {movements.map((m) => (
              <li key={m.id} className="flex justify-between py-2">
                <span>
                  {formatDateTime(m.createdAt)} · {m.type === "sangria" ? "Sangria" : "Suprimento"}
                  {m.notes && <span className="text-slate-500"> · {m.notes}</span>}
                </span>
                <span>{formatMoney(m.amountCents)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
