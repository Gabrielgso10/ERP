import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { can, canOpenSales } from "@/lib/permissions";
import { listSales, salesTotals, saleScope } from "@/server/sales";
import { ButtonLink, Card, EmptyState, Input, PageHeader } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { dayRange, formatDateTime, formatMoney, todayISO } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { paymentLabel } from "@/lib/sales";

export const metadata = { title: "Vendas" };

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string; caixa?: string; pagina?: string }>;
}) {
  const session = await requireSession();
  if (!canOpenSales(session)) redirect("/painel");
  const money = can(session, "faturamento");
  const sp = await searchParams;
  const caixa = money && sp.caixa && isUuid(sp.caixa) ? sp.caixa : undefined;
  // Sem filtro de caixa, mostra o dia de hoje por padrão.
  // Quem não vê o faturamento recebe só as próprias vendas das últimas 24 horas, sem filtros nem totais.
  const de = money ? (sp.de ?? (caixa ? undefined : todayISO())) : undefined;
  const ate = money ? (sp.ate ?? de) : undefined;
  const from = de ? dayRange(de)?.from : undefined;
  const to = ate ? dayRange(ate)?.to : undefined;

  const page = pageNumber(sp.pagina);
  const filter = { from, to, cashRegisterId: caixa, scope: saleScope(session) };
  const [rows, totals] = await Promise.all([listSales(session.companyId, filter, pageWindow(page)), salesTotals(session.companyId, filter)]);

  return (
    <>
      <PageHeader title={money ? "Vendas" : "Minhas vendas"} actions={can(session, "vender") && <ButtonLink href="/pdv">Nova venda</ButtonLink>} />
      {money ? (
        <>
          <form className="mb-4 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-slate-600">De</span>
              <Input type="date" name="de" defaultValue={de} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-slate-600">Até</span>
              <Input type="date" name="ate" defaultValue={ate} />
            </label>
            <button className="btn-secondary">Filtrar</button>
            {caixa && <span className="text-sm text-slate-500">Filtrando por um caixa · <Link href="/vendas" className="underline">limpar</Link></span>}
          </form>

          <div className="mb-4 grid gap-4 sm:grid-cols-3">
            <Card>
              <p className="text-sm text-slate-500">Vendas</p>
              <p className="text-2xl font-semibold">{totals.completed}</p>
            </Card>
            <Card>
              <p className="text-sm text-slate-500">Total</p>
              <p className="text-2xl font-semibold">{formatMoney(totals.totalCents)}</p>
            </Card>
            <Card>
              <p className="text-sm text-slate-500">Ticket médio</p>
              <p className="text-2xl font-semibold">{formatMoney(totals.completed ? Math.round(totals.totalCents / totals.completed) : 0)}</p>
            </Card>
          </div>
        </>
      ) : (
        <p className="mb-4 text-sm text-slate-500">As vendas que você registrou nas últimas 24 horas, para reimprimir o cupom ou emitir a nota.</p>
      )}

      {rows.length === 0 ? (
        <EmptyState>{money ? "Nenhuma venda no período." : "Você não registrou vendas nas últimas 24 horas."}</EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nº</th>
                <th className="px-4 py-2">Data</th>
                <th className="px-4 py-2">Cliente</th>
                <th className="px-4 py-2">Pagamento</th>
                <th className="px-4 py-2 text-right">Total</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className={`hover:bg-slate-50 ${r.status === "canceled" ? "text-slate-400" : ""}`}>
                  <td data-main className="px-4 py-2">
                    <RowLink href={`/vendas/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                      {r.number}
                    </RowLink>
                  </td>
                  <td data-label="Data" className="px-4 py-2">{formatDateTime(r.createdAt)}</td>
                  <td data-label="Cliente" className="px-4 py-2">{r.customerName ?? "—"}</td>
                  <td data-label="Pagamento" className="px-4 py-2">{r.methods.map(paymentLabel).join(", ")}</td>
                  <td data-label="Total" className={`px-4 py-2 text-right ${r.status === "canceled" ? "line-through" : ""}`}>{formatMoney(r.totalCents)}</td>
                  <td data-label="Situação" className="px-4 py-2">
                    {r.status === "canceled" ? (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Cancelada</span>
                    ) : (
                      <span className="rounded-full bg-success-100 px-2 py-0.5 text-xs font-medium text-success-800">Concluída</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/vendas" params={{ de, ate, caixa }} page={page} total={totals.rows} />
        </>
      )}
    </>
  );
}
