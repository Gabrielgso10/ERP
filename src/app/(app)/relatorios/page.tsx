import { getCurrentCompany, requirePermission } from "@/server/auth";
import { revenueSummary } from "@/server/reports";
import { buildReport, REPORT_VIEWS, type ColumnKind, type ReportView } from "@/server/report-tables";
import { can } from "@/lib/permissions";
import { ButtonLink, Card, EmptyState, PageHeader, cx } from "@/components/ui";
import { BarList, PeriodFilter, Tabs } from "@/components/period-filter";
import { formatMoney, formatQuantity } from "@/lib/format";
import { addDaysISO, eachDay, formatDate, percentChange, resolvePeriod } from "@/lib/finance";
import { hasModule } from "@/lib/segments";

export const metadata = { title: "Relatórios" };

function fmt(kind: ColumnKind, v: string | number) {
  switch (kind) {
    case "money":
      return formatMoney(Number(v));
    case "qty":
      return formatQuantity(v);
    case "int":
      return String(v);
    case "percent":
      return `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
    default:
      return String(v);
  }
}

function Change({ value }: { value: number | null }) {
  if (value == null) return <span className="text-xs text-slate-400">sem base de comparação</span>;
  const up = value >= 0;
  return (
    <span className={cx("text-xs font-medium", up ? "text-success-700" : "text-red-600")}>
      {up ? "▲" : "▼"} {Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs. período anterior
    </span>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; de?: string; ate?: string; por?: string }>;
}) {
  const session = await requirePermission("relatorios");
  const company = await getCurrentCompany();
  const sp = await searchParams;
  const views = REPORT_VIEWS.filter((v) => v.value !== "profissional" || hasModule(company, "agenda"));
  const view = (views.find((v) => v.value === sp.por)?.value ?? "dia") as ReportView;
  const { from, to, preset } = resolvePeriod(sp, "mes");

  // Período anterior do mesmo tamanho, para comparar.
  const days = eachDay(from, to).length;
  const prevTo = addDaysISO(from, -1);
  const prevFrom = addDaysISO(prevTo, -(days - 1));

  const [summary, previous, table] = await Promise.all([
    revenueSummary(session.companyId, from, to),
    revenueSummary(session.companyId, prevFrom, prevTo),
    buildReport(session.companyId, view, from, to),
  ]);

  const periodQs: Record<string, string> = preset ? { periodo: preset } : { de: from, ate: to };
  const tabHref = (por: string) => `/relatorios?${new URLSearchParams({ ...periodQs, por })}`;
  const csvHref = `/relatorios/exportar?${new URLSearchParams({ de: from, ate: to, por: view })}`;
  const label = table.columns[0];

  return (
    <>
      <PageHeader
        title="Relatórios de faturamento"
        actions={
          <>
            <a href={csvHref} className="btn-secondary">
              Baixar planilha (CSV)
            </a>
            {can(session, "notas") && <ButtonLink href="/relatorios/contador">Arquivo para o contador</ButtonLink>}
          </>
        }
      />
      <PeriodFilter basePath="/relatorios" from={from} to={to} preset={preset} keep={{ por: view }} />
      <p className="mb-4 text-sm text-slate-500">
        {formatDate(from)} a {formatDate(to)} · comparado com {formatDate(prevFrom)} a {formatDate(prevTo)}
      </p>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-sm text-slate-500">Faturamento</p>
          <p className="text-2xl font-semibold">{formatMoney(summary.totalCents)}</p>
          <Change value={percentChange(summary.totalCents, previous.totalCents)} />
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Vendas</p>
          <p className="text-2xl font-semibold">{summary.count}</p>
          <Change value={percentChange(summary.count, previous.count)} />
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Ticket médio</p>
          <p className="text-2xl font-semibold">{formatMoney(summary.ticketCents)}</p>
          <Change value={percentChange(summary.ticketCents, previous.ticketCents)} />
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Descontos dados</p>
          <p className="text-2xl font-semibold">{formatMoney(summary.discountCents)}</p>
        </Card>
      </div>

      <Tabs active={view} items={views.map((v) => ({ key: v.value, label: v.label, href: tabHref(v.value) }))} />

      {table.commissions && table.rows.length > 0 && (
        <Card>
          <p className="font-semibold">Comissão comprovada: {formatMoney(table.commissions.recorded)}</p>
          <p className="text-sm text-slate-600">Legado estimado pela taxa atual: {formatMoney(table.commissions.estimated)} (fora do total comprovado).</p>
        </Card>
      )}
      {table.rows.length === 0 ? (
        <EmptyState>Nenhuma venda no período.</EmptyState>
      ) : (
        <div className={cx("grid gap-6", table.columns.length > 6 ? "2xl:grid-cols-[1fr_22rem]" : "xl:grid-cols-[1fr_22rem]")}>
          <div className="table-card">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {table.columns.map((c) => (
                    <th key={c.label} className={cx("px-4 py-2", c.kind === "text" ? "text-left" : "text-right")}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {table.rows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    {table.columns.map((c, j) => (
                      <td key={j} data-main={j === 0 || undefined} data-label={j ? c.label : undefined} className={cx("px-4 py-2", c.kind === "text" ? "text-left" : "text-right tabular-nums")}>
                        {fmt(c.kind, r[j])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Card>
            <h2 className="mb-3 font-semibold">
              {view === "dia" ? "Faturamento por dia" : `Top 10 · ${label.label.toLowerCase()}`}
            </h2>
            <BarList
              rows={table.ranking ?? (view === "dia" ? table.rows : table.rows.slice(0, 10)).map((r) => ({
                label: String(r[0]),
                value: Number(r[table.valueCol]),
              }))}
              format={formatMoney}
            />
          </Card>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Considera as vendas concluídas no PDV (canceladas ficam de fora). O desconto de cada venda é dividido entre os itens,
        então a soma por produto/serviço bate com o faturamento.
      </p>
    </>
  );
}
