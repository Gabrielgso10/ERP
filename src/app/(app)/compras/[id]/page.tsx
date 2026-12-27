import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { getPurchase } from "@/server/purchases";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { formatMoney, formatPhone, formatQuantity, todayISO } from "@/lib/format";
import { financeStatus, formatDate } from "@/lib/finance";
import { landedUnitCosts } from "@/lib/stock";
import { hasModule } from "@/lib/segments";
import { isUuid } from "@/lib/ids";
import { PurchaseStatusPill } from "../status";
import { StatusPill } from "../../financeiro/tabs";
import { ReceiveForm } from "./receive-form";
import { CancelPurchaseForm } from "./cancel-form";

export const metadata = { title: "Compra" };

export default async function PurchasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ recebida?: string; importada?: string }> }) {
  const session = await requirePermission("compras");
  const company = await getCurrentCompany();
  const { id } = await params;
  const { recebida, importada } = await searchParams;
  if (!isUuid(id)) notFound();
  const data = await getPurchase(session.companyId, id);
  if (!data) notFound();
  const c = data.purchase;
  const finance = hasModule(company, "financeiro");
  const landed = landedUnitCosts(data.items, c.freightCents, c.discountCents);
  const today = todayISO();

  return (
    <>
      <PageHeader
        title={`Compra nº ${c.number}`}
        actions={
          <>
            {c.status === "aberto" && !c.receivedDate && (
              <ButtonLink href={`/compras/${c.id}/editar`} variant="secondary">
                Editar pedido
              </ButtonLink>
            )}
            <Link href="/compras" className="self-center text-sm text-slate-600 hover:underline">
              ← Compras
            </Link>
          </>
        }
      />
      {importada && !recebida && !c.receivedDate && c.status !== "cancelado" && (
        <p role="status" className="mb-4 rounded-md bg-success-50 px-4 py-3 text-sm text-success-800">
          Compra criada a partir da nota. Confira os itens e use “Dar entrada no estoque” para somar no estoque e lançar as contas a pagar.
        </p>
      )}
      {recebida && c.receivedDate && c.status !== "cancelado" && (
        <p role="status" className="mb-4 rounded-md bg-success-50 px-4 py-3 text-sm text-success-800">
          Entrada registrada. {c.status === "aberto" ? "Ainda há saldo a receber." : "Pedido recebido."}
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <PurchaseStatusPill status={c.status} received={!!c.receivedDate} closed={c.balanceClosed} />
              <span className="text-2xl font-semibold">Pedido: {formatMoney(c.totalCents)}</span>
              <span className="text-sm text-slate-500">
                {data.supplierName ? (
                  <Link href={`/fornecedores/${c.supplierId}`} className="text-emerald-700 hover:underline">
                    {data.supplierName}
                  </Link>
                ) : (
                  "Sem fornecedor"
                )}
                {data.supplierPhone && ` · ${formatPhone(data.supplierPhone)}`}
              </span>
            </div>
            <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-slate-500">Pedido</dt>
                <dd>{formatDate(c.orderDate)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Previsão</dt>
                <dd>{c.expectedDate ? formatDate(c.expectedDate) : "—"}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Entrega</dt>
                <dd>{c.receivedDate ? formatDate(c.receivedDate) : "—"}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Nota fiscal</dt>
                <dd>{c.invoiceNumber ?? "—"}</dd>
              </div>
            </dl>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-slate-600">
                  <tr className="border-b border-slate-200">
                    <th className="py-2">Produto</th>
                    <th className="py-2 text-right">Qtd.</th>
                    <th className="py-2 text-right">Custo unit.</th>
                    <th className="py-2 text-right" title="Com frete e desconto rateados">
                      Custo final
                    </th>
                    <th className="py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((i, idx) => (
                    <tr key={i.id}>
                      <td data-main className="py-2">
                        {i.productId ? (
                          <Link href={`/produtos/${i.productId}`} className="hover:underline">
                            {i.description}
                          </Link>
                        ) : (
                          i.description
                        )}
                      </td>
                      <td data-label="Qtd." className="py-2 text-right">
                        {formatQuantity(i.quantity)} {i.unit}
                        {c.receivedDate && <span className="block text-xs text-slate-600">Recebido: {formatQuantity(i.receivedQty)}</span>}
                      </td>
                      <td data-label="Custo unit." className="py-2 text-right">{formatMoney(i.unitCostCents)}</td>
                      <td data-label="Custo final" className="py-2 text-right text-slate-600">{formatMoney(landed[idx])}</td>
                      <td data-label="Total" className="py-2 text-right">{formatMoney(i.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="text-sm">
                  <tr>
                    <td colSpan={4} className="pt-3 text-right text-slate-500">
                      Produtos
                    </td>
                    <td className="pt-3 text-right">{formatMoney(c.subtotalCents)}</td>
                  </tr>
                  {c.freightCents > 0 && (
                    <tr>
                      <td colSpan={4} className="text-right text-slate-500">
                        Frete
                      </td>
                      <td className="text-right">+ {formatMoney(c.freightCents)}</td>
                    </tr>
                  )}
                  {c.discountCents > 0 && (
                    <tr>
                      <td colSpan={4} className="text-right text-slate-500">
                        Desconto
                      </td>
                      <td className="text-right">− {formatMoney(c.discountCents)}</td>
                    </tr>
                  )}
                  <tr className="font-semibold">
                    <td colSpan={4} className="text-right">
                      Total
                    </td>
                    <td className="text-right">{formatMoney(c.totalCents)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {c.notes && <p className="mt-3 text-sm whitespace-pre-line text-slate-600">{c.notes}</p>}
            {c.cancelReason && <p className="mt-3 text-sm text-red-700">Cancelada: {c.cancelReason}</p>}
          </Card>

          {c.status === "aberto" && (
            <Card>
              <h2 className="mb-1 font-semibold">Mercadoria chegou? Dar entrada</h2>
              <p className="mb-4 text-sm text-slate-500">
                Informe o que chegou agora. Use zero para itens que não chegaram. A primeira entrada bloqueia a edição do pedido.
              </p>
              <ReceiveForm key={c.receipts.length} id={c.id} revision={c.receipts.length}
                items={data.items} freight={c.freightCents} discount={c.discountCents}
                today={today} finance={finance} invoiceNumber={c.invoiceNumber} />
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {c.receipts.length > 0 && (
            <Card>
              <h2 className="font-semibold">Histórico de entregas</h2>
              {c.receipts.map((entry, index) => (
                <div key={index} className="mt-2 border-t pt-2 text-sm">
                  <p>{formatDate(entry.date)} · {formatMoney(entry.amountCents)} {entry.invoice && `· NF ${entry.invoice}`}</p>
                  {entry.lines.map((line) => {
                    const item = data.items.find((i) => i.id === line.itemId);
                    return <p key={line.itemId}>{item?.description}: {formatQuantity(line.quantity)} {item?.unit}</p>;
                  })}
                </div>
              ))}
              <p className="mt-2 font-medium">Total das entregas: {formatMoney(c.receipts.reduce((sum, r) => sum + r.amountCents, 0))}</p>
              {c.balanceClosed && <p>Saldo encerrado sem nova entrada ou cobrança.</p>}
            </Card>
          )}
          {c.receivedDate && c.status !== "cancelado" && finance && (
            <Card>
              <h2 className="mb-3 font-semibold">Contas a pagar</h2>
              {data.payables.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma conta lançada para esta compra.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {data.payables.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                      <Link href={`/financeiro/${e.id}`} className="text-emerald-700 hover:underline">
                        {e.installments > 1 ? `${e.installment}/${e.installments} · ` : ""}
                        {formatDate(e.dueDate)}
                      </Link>
                      <span className="flex items-center gap-2">
                        <StatusPill status={financeStatus(e, today)} />
                        {formatMoney(e.amountCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {c.status !== "cancelado" && (
            <Card>
              <h2 className="mb-1 font-semibold">{c.receivedDate ? "Estornar compra" : "Cancelar pedido"}</h2>
              <p className="mb-3 text-sm text-slate-500">
                {c.receivedDate
                  ? "Tira do estoque o que entrou e apaga as contas a pagar em aberto. Se alguma parcela já foi paga, estorne o pagamento no financeiro antes."
                  : "O pedido fica como cancelado e nada muda no estoque."}
              </p>
              <CancelPurchaseForm id={c.id} received={!!c.receivedDate} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
