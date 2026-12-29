import Link from "next/link";
import { requirePermission } from "@/server/auth";
import { can } from "@/lib/permissions";
import { entriesTotals, listEntries, openTotals, type EntryFilter } from "@/server/finance";
import { ButtonLink, Card, EmptyState, Input, PageHeader, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { formatMoney } from "@/lib/format";
import { financeStatus, formatDate } from "@/lib/finance";
import { FinanceTabs, StatusPill } from "./tabs";
import { QuickSettle } from "./quick-settle";

export const metadata = { title: "Financeiro" };

const SITUATIONS = [
  { value: "abertas", label: "Em aberto" },
  { value: "atrasadas", label: "Atrasadas" },
  { value: "pagas", label: "Pagas" },
  { value: "todas", label: "Todas" },
] as const;

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string; situacao?: string; de?: string; ate?: string; q?: string; pagina?: string }>;
}) {
  const session = await requirePermission("financeiro");
  const sp = await searchParams;
  const type = sp.tipo === "pagar" ? "pagar" : "receber";
  const situation = (SITUATIONS.find((s) => s.value === sp.situacao)?.value ?? "abertas") as EntryFilter["situation"];
  const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const from = valid(sp.de);
  const to = valid(sp.ate);

  const page = pageNumber(sp.pagina);
  const filter: EntryFilter = { type, situation, from, to, q: sp.q };
  const [rows, listTotals, totals] = await Promise.all([
    listEntries(session.companyId, filter, pageWindow(page)),
    entriesTotals(session.companyId, filter),
    openTotals(session.companyId, type),
  ]);
  const isPay = type === "pagar";
  const qs = (extra: Record<string, string>) =>
    "/financeiro?" + new URLSearchParams({ tipo: type, ...(sp.q ? { q: sp.q } : {}), ...extra }).toString();

  return (
    <>
      <PageHeader
        title="Financeiro"
        actions={<ButtonLink href={`/financeiro/nova?tipo=${type}`}>{isPay ? "Nova conta a pagar" : "Nova conta a receber"}</ButtonLink>}
      />
      <FinanceTabs active={type} />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-sm text-slate-500">Atrasado</p>
          <p className={cx("text-2xl font-semibold", totals.overdueCents > 0 && "text-red-600")}>{formatMoney(totals.overdueCents)}</p>
          <p className="text-xs text-slate-500">{totals.overdueCount} conta(s)</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Vence hoje</p>
          <p className="text-2xl font-semibold">{formatMoney(totals.todayCents)}</p>
          <p className="text-xs text-slate-500">{totals.todayCount} conta(s)</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Próximos 7 dias</p>
          <p className="text-2xl font-semibold">{formatMoney(totals.next7Cents)}</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">{isPay ? "Total a pagar" : "Total a receber"}</p>
          <p className="text-2xl font-semibold">{formatMoney(totals.totalCents)}</p>
        </Card>
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {SITUATIONS.map((s) => (
          <Link
            key={s.value}
            href={qs({ situacao: s.value })}
            className={cx(
              "tap rounded-full border px-3 py-1 text-sm",
              situation === s.value ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {s.label}
          </Link>
        ))}
      </div>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="tipo" value={type} />
        <input type="hidden" name="situacao" value={situation} />
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Buscar</span>
          <Input name="q" defaultValue={sp.q ?? ""} placeholder="Descrição, categoria, nome..." />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">{situation === "pagas" ? "Pagas de" : "Vencimento de"}</span>
          <Input type="date" name="de" defaultValue={from} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">até</span>
          <Input type="date" name="ate" defaultValue={to} />
        </label>
        <button className="btn-secondary">Filtrar</button>
      </form>

      {rows.length === 0 ? (
        <EmptyState>
          Nenhuma conta {isPay ? "a pagar" : "a receber"} com esse filtro.{" "}
          <Link href={`/financeiro/nova?tipo=${type}`} className="text-emerald-700 underline">
            Lançar uma conta
          </Link>
        </EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Vencimento</th>
                <th className="px-4 py-2">Descrição</th>
                <th className="px-4 py-2">Categoria</th>
                <th className="px-4 py-2">{isPay ? "Fornecedor" : "Cliente"}</th>
                <th className="px-4 py-2 text-right">Valor</th>
                <th className="px-4 py-2">Situação</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ entry: e, customerName }) => {
                const status = financeStatus(e);
                return (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td data-label="Vencimento" className="px-4 py-2 whitespace-nowrap">
                      {formatDate(e.dueDate)}
                      {e.paidDate && <span className="block text-xs text-slate-500">pago {formatDate(e.paidDate)}</span>}
                    </td>
                    <td data-main className="px-4 py-2">
                      <RowLink href={`/financeiro/${e.id}`} className="font-medium text-emerald-700 hover:underline">
                        {e.description}
                      </RowLink>
                      {e.installments > 1 && (
                        <span className="ml-1 text-xs text-slate-500">
                          ({e.installment}/{e.installments})
                        </span>
                      )}
                    </td>
                    <td data-label="Categoria" className="px-4 py-2">{e.category ?? "—"}</td>
                    <td data-label={isPay ? "Fornecedor" : "Cliente"} className="px-4 py-2">{customerName ?? e.counterparty ?? "—"}</td>
                    <td data-label="Valor" className="px-4 py-2 text-right tabular-nums whitespace-nowrap">
                      {formatMoney(e.paidDate ? (e.paidAmountCents ?? 0) : e.amountCents)}
                    </td>
                    <td data-label="Situação" className="px-4 py-2">
                      <StatusPill status={status} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      {!e.paidDate && e.saleId && e.customerId && can(session, "crediario") && (
                        <Link href={`/crediario/${e.customerId}`} className="text-emerald-700 hover:underline">
                          Receber no crediário
                        </Link>
                      )}
                      {!e.paidDate && !e.saleId && <QuickSettle id={e.id} amountCents={e.amountCents} label={isPay ? "Pagar" : "Receber"} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50 font-medium">
              <tr>
                <td className="px-4 py-2" colSpan={4}>
                  {listTotals.count} conta(s) no filtro
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{formatMoney(listTotals.totalCents)}</td>
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <Pagination basePath="/financeiro" params={{ tipo: type, situacao: situation, de: from, ate: to, q: sp.q }} page={page} total={listTotals.count} />
        </>
      )}
    </>
  );
}
