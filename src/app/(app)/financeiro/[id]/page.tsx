import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth";
import { customerOption } from "@/server/customers";
import { getEntry, listCategories, listGroup } from "@/server/finance";
import { Card, PageHeader } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { financeStatus, formatDate } from "@/lib/finance";
import { paymentLabel } from "@/lib/sales";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/ids";
import { EntryForm } from "../entry-form";
import { DeleteEntryButtons, ReopenButton, SettleForm } from "../settle-form";
import { StatusPill } from "../tabs";

export const metadata = { title: "Conta" };

export default async function EntryPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission("financeiro");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const entry = await getEntry(session.companyId, id);
  if (!entry) notFound();
  const isPay = entry.type === "pagar";
  const [categories, customer, group] = await Promise.all([
    listCategories(session.companyId, entry.type),
    customerOption(session.companyId, isPay ? null : entry.customerId),
    entry.groupId ? listGroup(session.companyId, entry.groupId) : Promise.resolve([]),
  ]);
  const status = financeStatus(entry);
  const hasNext = group.some((g) => g.installment > entry.installment && !g.paidDate);

  return (
    <>
      <PageHeader
        title={`${entry.description}${entry.installments > 1 ? ` (${entry.installment}/${entry.installments})` : ""}`}
        actions={
          <Link href={`/financeiro?tipo=${entry.type}`} className="text-sm text-slate-600 hover:underline">
            ← {isPay ? "Contas a pagar" : "Contas a receber"}
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card>
            <div className="mb-3 flex items-center gap-3">
              <StatusPill status={status} />
              <span className="text-2xl font-semibold">{formatMoney(entry.amountCents)}</span>
              <span className="text-sm text-slate-500">vence {formatDate(entry.dueDate)}</span>
            </div>
            {entry.paidDate ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">
                  {isPay ? "Pago" : "Recebido"} em <b>{formatDate(entry.paidDate)}</b>: {formatMoney(entry.paidAmountCents ?? 0)}
                  {entry.paymentMethod && ` · ${paymentLabel(entry.paymentMethod)}`}
                </p>
                {!entry.saleId && <ReopenButton id={entry.id} />}
              </div>
            ) : (
              (!entry.saleId && <SettleForm id={entry.id} amountCents={entry.amountCents} isPay={isPay} />)
            )}
          </Card>
          {entry.saleId ? (
            <Card className="text-sm text-slate-600">
              Esta parcela é do crediário e acompanha a venda: recebimento, desconto e correção são feitos na tela do cliente.
              {entry.customerId && can(session, "crediario") && (
                <Link href={`/crediario/${entry.customerId}`} className="ml-1 font-medium text-emerald-700 underline">
                  Abrir o crediário
                </Link>
              )}
            </Card>
          ) : (
          <Card>
            <h2 className="mb-4 font-semibold">Editar</h2>
            <EntryForm type={entry.type} entry={entry} categories={categories} customer={customer && { id: customer.id, name: customer.name }} />
          </Card>
          )}
        </div>
        <div className="space-y-6">
          {group.length > 1 && (
            <Card>
              <h2 className="mb-3 font-semibold">Parcelas</h2>
              <ul className="divide-y divide-slate-100 text-sm">
                {group.map((g) => (
                  <li key={g.id} className={`flex items-center justify-between gap-2 py-2 ${g.id === entry.id ? "font-medium" : ""}`}>
                    <Link href={`/financeiro/${g.id}`} className="hover:underline">
                      {g.installment}/{g.installments} · {formatDate(g.dueDate)}
                    </Link>
                    <span className="flex items-center gap-2">
                      {formatMoney(g.amountCents)}
                      <StatusPill status={financeStatus(g)} />
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {!entry.saleId && (
            <Card>
              <h2 className="mb-3 font-semibold">Excluir</h2>
              <DeleteEntryButtons id={entry.id} hasNext={hasNext} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
