import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requirePermission } from "@/server/auth";
import { getEntry, listCategories, listGroup } from "@/server/finance";
import { Card, PageHeader } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { financeStatus, formatDate } from "@/lib/finance";
import { paymentLabel } from "@/lib/sales";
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
  const c = schema.customers;
  const [categories, customers, group] = await Promise.all([
    listCategories(session.companyId, entry.type),
    isPay
      ? Promise.resolve([])
      : db
          .select({ id: c.id, name: c.name })
          .from(c)
          .where(and(eq(c.companyId, session.companyId), eq(c.active, true)))
          .orderBy(asc(c.name))
          .limit(5000),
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
                <ReopenButton id={entry.id} />
              </div>
            ) : (
              <SettleForm id={entry.id} amountCents={entry.amountCents} isPay={isPay} />
            )}
          </Card>
          <Card>
            <h2 className="mb-4 font-semibold">Editar</h2>
            <EntryForm type={entry.type} entry={entry} categories={categories} customers={customers} />
          </Card>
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
          <Card>
            <h2 className="mb-3 font-semibold">Excluir</h2>
            <DeleteEntryButtons id={entry.id} hasNext={hasNext} />
          </Card>
        </div>
      </div>
    </>
  );
}
