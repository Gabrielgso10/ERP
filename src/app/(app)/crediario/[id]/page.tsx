import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { creditSummary, installmentsTotals, listInstallments } from "@/server/credit";
import { getCustomer } from "@/server/customers";
import { ButtonLink, Card, PageHeader, cx } from "@/components/ui";
import { Pagination } from "@/components/pagination";
import { reminderMessage } from "@/lib/credit";
import { whatsappLink } from "@/lib/customers";
import { financeStatus, formatDate } from "@/lib/finance";
import { formatMoney } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { can } from "@/lib/permissions";
import { paymentLabel } from "@/lib/sales";
import { StatusPill } from "../../financeiro/tabs";
import { ReceiveForm, UndoReceiptButton } from "../receive-form";

export const metadata = { title: "Crediário do cliente" };

export default async function CustomerCreditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pagina?: string }> }) {
  const session = await requirePermission("crediario");
  const { id } = await params;
  const customer = isUuid(id) ? await getCustomer(session.companyId, id) : null;
  if (!customer) notFound();
  const page = pageNumber((await searchParams).pagina);
  const paidFilter = { situation: "recebidas", customerId: customer.id } as const;
  const [company, summary, open, paid, paidTotals] = await Promise.all([
    getCurrentCompany(),
    creditSummary(session.companyId, customer.id),
    listInstallments(session.companyId, { situation: "abertas", customerId: customer.id }, { limit: 500, offset: 0 }),
    listInstallments(session.companyId, paidFilter, pageWindow(page)),
    installmentsTotals(session.companyId, paidFilter),
  ]);
  const overdue = open.filter(({ entry }) => financeStatus(entry) === "atrasada").map(({ entry }) => entry);
  const wa = overdue.length ? whatsappLink(customer.phone, reminderMessage(customer.name, company.tradeName ?? company.name, overdue)) : null;
  const seesSales = can(session, "faturamento");
  const sale = (saleId: string | null, number: number) =>
    seesSales ? (
      <Link href={`/vendas/${saleId}`} className="text-emerald-700 hover:underline">
        venda nº {number}
      </Link>
    ) : (
      `venda nº ${number}`
    );

  return (
    <>
      <PageHeader
        title={customer.name}
        actions={
          <>
            {can(session, "clientes") && (
              <ButtonLink href={`/clientes/${customer.id}`} variant="secondary">
                Ver cadastro
              </ButtonLink>
            )}
            <ButtonLink href="/crediario" variant="secondary">
              Voltar
            </ButtonLink>
          </>
        }
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <p className="text-sm text-slate-500">Deve no crediário</p>
            <p className="text-2xl font-semibold">{formatMoney(summary.openCents)}</p>
          </Card>
          <Card>
            <p className="text-sm text-slate-500">Em atraso</p>
            <p className={cx("text-2xl font-semibold", summary.overdueCents > 0 && "text-red-600")}>{formatMoney(summary.overdueCents)}</p>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="text-sm text-emerald-700 hover:underline">
                Lembrar pelo WhatsApp
              </a>
            )}
          </Card>
        </div>

        <Card>
          <h2 className="mb-3 font-semibold">Parcelas em aberto</h2>
          {open.length === 0 ? (
            <p className="text-sm text-slate-500">Nada em aberto.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {open.map(({ entry: e, saleNumber }) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span>
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      <span className="tabular-nums">{formatMoney(e.amountCents)}</span> vence {formatDate(e.dueDate)}
                      <StatusPill status={financeStatus(e)} />
                    </span>
                    <span className="text-slate-500">
                      Parcela {e.installment}/{e.installments} · {sale(e.saleId, saleNumber)}
                    </span>
                  </span>
                  <ReceiveForm key={e.revision} id={e.id} revision={e.revision} amountCents={e.amountCents} label={`parcela ${e.installment}/${e.installments} da venda ${saleNumber}`} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        {paidTotals.count > 0 && (
          <Card>
            <h2 className="mb-3 font-semibold">Recebidas</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {paid.map(({ entry: e, saleNumber, receivedByName }) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span>
                    <span className="font-medium">
                      {formatMoney(e.paidAmountCents ?? 0)} em {formatDate(e.paidDate)}
                      {e.paymentMethod ? ` · ${paymentLabel(e.paymentMethod)}` : " · encerrada sem recebimento"}
                    </span>
                    <span className="block text-slate-500">
                      Parcela {e.installment}/{e.installments} de {formatMoney(e.amountCents)} · {sale(e.saleId, saleNumber)}
                      {receivedByName && ` · por ${receivedByName}`}
                    </span>
                  </span>
                  {(e.receivedBy === session.userId || can(session, "conferir_caixa")) && (
                    <UndoReceiptButton
                      key={e.revision}
                      id={e.id}
                      revision={e.revision}
                      received={`${formatMoney(e.paidAmountCents ?? 0)}${e.paymentMethod ? `, ${paymentLabel(e.paymentMethod)}` : ""}`}
                      label={`parcela ${e.installment}/${e.installments} da venda ${saleNumber}`}
                    />
                  )}
                </li>
              ))}
            </ul>
            <Pagination basePath={`/crediario/${customer.id}`} params={{}} page={page} total={paidTotals.count} />
          </Card>
        )}
      </div>
    </>
  );
}
