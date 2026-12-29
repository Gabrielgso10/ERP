import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { getSale, saleScope } from "@/server/sales";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { formatDateTime, formatMoney, formatQuantity } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { paymentLabel } from "@/lib/sales";
import { formatDate } from "@/lib/finance";
import { CancelSaleForm } from "./cancel-form";
import { FiscalPanel } from "./fiscal-panel";
import { listSaleDocuments, manualCheckOptions } from "@/server/fiscal/emit";
import { getFiscalSettings } from "@/server/fiscal/settings";
import { FISCAL_ENV_SHORT, FISCAL_STATUS_LABELS } from "@/lib/fiscal/venda";
import { faltaCancelamento, xmlDoCancelamento } from "@/lib/fiscal/evento-cancelamento";
import { faltaProtocolo } from "@/lib/fiscal/xml-autorizado";
import { can, canOpenSales, canOperateFiscal } from "@/lib/permissions";

export const metadata = { title: "Venda" };

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  if (!canOpenSales(session)) redirect("/painel");
  const data = isUuid(id) ? await getSale(session.companyId, id, saleScope(session)) : null;
  if (!data) notFound();
  const { sale, items, payments, installments } = data;
  const canceled = sale.status === "canceled";
  const [docs, fiscal] = await Promise.all([listSaleDocuments(session.companyId, sale.id), getFiscalSettings(session.companyId)]);
  const activeKinds = new Set(docs.filter((d) => ["simulado", "processando", "autorizado", "contingencia"].includes(d.status)).map((d) => d.kind));
  const hasProducts = items.some((i) => i.kind === "product");
  const hasServices = items.some((i) => i.kind === "service");
  const canOperate = canOperateFiscal(session);
  const canEmit: ("nfce" | "nfse")[] = canceled || !canOperate
    ? []
    : [
        ...(fiscal?.nfceEnabled && hasProducts && !activeKinds.has("nfce") ? (["nfce"] as const) : []),
        ...(fiscal?.nfseEnabled && hasServices && !activeKinds.has("nfse") ? (["nfse"] as const) : []),
      ];
  const authorizedOpen = docs.some((d) => d.status === "autorizado");

  return (
    <>
      <PageHeader
        title={`Venda nº ${sale.number}`}
        actions={
          <ButtonLink href="/vendas" variant="secondary">
            Voltar
          </ButtonLink>
        }
      />
      {canceled && (
        <p className="mb-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">
          Cancelada em {formatDateTime(sale.canceledAt!)}
          {sale.cancelReason && <> · Motivo: {sale.cancelReason}</>}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-3 font-semibold">Itens</h2>
          <table className="w-full text-left text-sm">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1">Descrição</th>
                <th className="py-1 text-right">Qtd.</th>
                <th className="py-1 text-right">Unitário</th>
                <th className="py-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((i) => (
                <tr key={i.id}>
                  <td data-main className="py-2">
                    {i.description}
                    {i.kind === "service" && <span className="ml-2 rounded bg-indigo-50 px-1.5 text-xs text-indigo-700">serviço</span>}
                  </td>
                  <td data-label="Qtd." className="py-2 text-right">
                    {formatQuantity(i.quantity)} {i.unit}
                  </td>
                  <td data-label="Unitário" className="py-2 text-right">{formatMoney(i.unitPriceCents)}</td>
                  <td data-label="Total" className="py-2 text-right">{formatMoney(i.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{formatMoney(sale.subtotalCents)}</dd>
            </div>
            {sale.discountCents > 0 && (
              <div className="flex justify-between">
                <dt>Desconto</dt>
                <dd>- {formatMoney(sale.discountCents)}</dd>
              </div>
            )}
            <div className="flex justify-between text-base font-semibold">
              <dt>Total</dt>
              <dd>{formatMoney(sale.totalCents)}</dd>
            </div>
          </dl>
        </Card>
        <div className="space-y-4">
          <Card>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Data</dt>
                <dd>{formatDateTime(sale.createdAt)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Cliente</dt>
                <dd>{data.customerName ?? "Não identificado"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Vendedor</dt>
                <dd>{data.userName ?? "—"}</dd>
              </div>
              {sale.notes && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Obs.</dt>
                  <dd>{sale.notes}</dd>
                </div>
              )}
            </dl>
          </Card>
          <Card>
            <h2 className="mb-2 font-semibold">Pagamento</h2>
            <dl className="space-y-1 text-sm">
              {payments.map((p) => (
                <div key={p.id} className="flex justify-between">
                  <dt>{paymentLabel(p.method)}</dt>
                  <dd>{formatMoney(p.amountCents)}</dd>
                </div>
              ))}
              {sale.changeCents > 0 && (
                <div className="flex justify-between text-amber-700">
                  <dt>Troco</dt>
                  <dd>{formatMoney(sale.changeCents)}</dd>
                </div>
              )}
            </dl>
            {installments.length > 0 && (
              <>
                <h3 className="mt-4 mb-1 text-sm font-semibold">Parcelas</h3>
                <ul className="space-y-1 text-sm">
                  {installments.map((i) => (
                    <li key={i.installment} className="flex justify-between gap-2">
                      <span>
                        {i.installment}/{i.installments} · {formatDate(i.dueDate)}
                        <span className="text-slate-500">{i.openCents === 0 ? " · quitada" : i.openCents < i.amountCents ? ` · faltam ${formatMoney(i.openCents)}` : ""}</span>
                      </span>
                      <span className="tabular-nums">{formatMoney(i.amountCents)}</span>
                    </li>
                  ))}
                </ul>
                {sale.customerId && can(session, "crediario") && (
                  <ButtonLink href={`/crediario/${sale.customerId}`} variant="secondary" className="mt-3">
                    Receber parcelas
                  </ButtonLink>
                )}
              </>
            )}
          </Card>
        </div>
      </div>
      <div className="mt-6">
        <FiscalPanel
          saleId={sale.id}
          canEmit={canEmit}
          canOperate={canOperate}
          canCancel={can(session, "cancelar_notas")}
          hint={
            !fiscal || (!fiscal.nfceEnabled && !fiscal.nfseEnabled)
              ? "A emissão de notas está desligada. Ligue em Configurações > Nota fiscal."
              : canceled && authorizedOpen
                ? "Venda cancelada. Confira a situação fiscal da nota e as opções de cancelamento com a gestão."
                : undefined
          }
          docs={docs.map((d) => ({
            id: d.id,
            kind: d.kind,
            status: d.status,
            statusLabel: FISCAL_STATUS_LABELS[d.status] ?? d.status,
            environment: FISCAL_ENV_SHORT[d.environment],
            number: d.number,
            series: d.series,
            total: formatMoney(d.totalCents),
            accessKey: d.accessKey,
            message: d.message,
            createdAt: formatDateTime(d.createdAt),
            cancelReason: d.cancelReason,
            needsCheck: d.needsCheck,
            noProtocol: faltaProtocolo(d),
            hasXml: d.xml !== null,
            hasCancelXml: d.status === "cancelado" && xmlDoCancelamento(d.cancelEvent) !== null,
            noCancelXml: faltaCancelamento(d),
            checkOptions: manualCheckOptions(d),
          }))}
        />
      </div>
      {!canceled && data.cashOpen && can(session, "cancelar_vendas") && (
        <Card className="mt-6">
          <h2 className="mb-3 font-semibold">Cancelar venda</h2>
          <CancelSaleForm id={sale.id} />
        </Card>
      )}
      {!canceled && !data.cashOpen && (
        <p className="mt-6 text-sm text-slate-500">O caixa desta venda já foi fechado, por isso ela não pode mais ser cancelada.</p>
      )}
    </>
  );
}
