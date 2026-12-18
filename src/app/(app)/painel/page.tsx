import Link from "next/link";
import { and, count, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { Card, PageHeader, cx } from "@/components/ui";
import { BarList } from "@/components/period-filter";
import { SEGMENT_TIPS, canSeeFinance, hasAgenda } from "@/lib/config";
import { countToday } from "@/server/agenda";
import { revenueByDay, revenueByItem, revenueSummary } from "@/server/reports";
import { cashFlow, openTotals } from "@/server/finance";
import { formatMoney, formatQuantity, todayISO } from "@/lib/format";
import { addMonths, daysInMonth, eachDay, monthEnd, monthStart, percentChange, sumBy } from "@/lib/finance";

export const metadata = { title: "Painel" };

function Stat({
  label,
  value,
  sub,
  href,
  tone,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  href?: string;
  tone?: "bad" | "good";
}) {
  const body = (
    <Card className={cx("h-full", href && "transition hover:border-emerald-400")}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cx("text-2xl font-semibold text-slate-900", tone === "bad" && "text-red-600", tone === "good" && "text-emerald-700")}>
        {value}
      </p>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default async function DashboardPage() {
  const session = await requireSession();
  const company = await getCurrentCompany();
  const manager = canSeeFinance(session.role);
  const today = todayISO();
  const mFrom = monthStart(today);
  // Mesmo pedaço do mês passado (1 até o mesmo dia), para comparar de forma justa.
  const prevFrom = addMonths(mFrom, -1);
  const prevDay = Math.min(Number(today.slice(8)), daysInMonth(Number(prevFrom.slice(0, 4)), Number(prevFrom.slice(5, 7))));
  const prevTo = `${prevFrom.slice(0, 8)}${String(prevDay).padStart(2, "0")}`;

  const [counts, lowStock, day, month, prevMonth, daily, top, receber, pagar, flow] = await Promise.all([
    Promise.all(
      [schema.customers, schema.products, schema.services].map((t) =>
        db.select({ n: count() }).from(t).where(eq(t.companyId, company.id)).then((r) => r[0].n),
      ),
    ),
    db
      .select({
        id: schema.products.id,
        name: schema.products.name,
        unit: schema.products.unit,
        stockQty: schema.products.stockQty,
        minStock: schema.products.minStock,
      })
      .from(schema.products)
      .where(
        and(
          eq(schema.products.companyId, company.id),
          eq(schema.products.active, true),
          sql`${schema.products.minStock} > 0`,
          sql`${schema.products.stockQty} <= ${schema.products.minStock}`,
        ),
      )
      .orderBy(schema.products.name)
      .limit(10),
    revenueSummary(company.id, today, today),
    manager ? revenueSummary(company.id, mFrom, today) : null,
    manager ? revenueSummary(company.id, prevFrom, prevTo) : null,
    manager ? revenueByDay(company.id, mFrom, today) : [],
    manager ? revenueByItem(company.id, mFrom, today, "all", 5) : [],
    manager ? openTotals(company.id, "receber", today) : null,
    manager ? openTotals(company.id, "pagar", today) : null,
    manager ? cashFlow(company.id, mFrom, monthEnd(today)) : [],
  ]);
  const [nCustomers, nProducts, nServices] = counts;
  const agendaToday = hasAgenda(company.segment) ? await countToday(company.id, today) : null;
  const isNew = nCustomers + nProducts + nServices < 3;

  const flowToDate = flow.filter((r) => r.date <= today);
  const monthPaid = sumBy(flowToDate, (r) => r.paidCents);
  const monthIn = sumBy(flowToDate, (r) => r.salesCents + r.receivedCents);
  const monthResult = monthIn - monthPaid;
  const monthProjected = flow.at(-1)?.projectedBalanceCents ?? 0;

  const dailyMap = new Map(daily.map((d) => [d.date, d.totalCents]));
  const monthDays = eachDay(mFrom, today);
  const maxDay = Math.max(1, ...monthDays.map((d) => dailyMap.get(d) ?? 0));

  return (
    <>
      <PageHeader title={`Olá, ${session.name.split(" ")[0]}!`} />
      {isNew && <p className="mb-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{SEGMENT_TIPS[company.segment]}</p>}

      <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase">Hoje</h2>
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Faturamento de hoje"
          value={formatMoney(day.totalCents)}
          sub={`${day.count} venda(s) · ticket médio ${formatMoney(day.ticketCents)}`}
          href="/vendas"
        />
        {agendaToday && (
          <Stat
            label="Agenda de hoje"
            value={`${agendaToday.pending} a atender`}
            sub={`${agendaToday.done} atendido(s) · ${agendaToday.noShow} falta(s)`}
            href="/agenda"
          />
        )}
        {receber && (
          <Stat
            label="A receber hoje"
            value={formatMoney(receber.todayCents)}
            sub={receber.overdueCents > 0 ? <span className="text-red-600">{formatMoney(receber.overdueCents)} atrasado</span> : "Nada atrasado"}
            href="/financeiro?tipo=receber"
          />
        )}
        {pagar && (
          <Stat
            label="A pagar hoje"
            value={formatMoney(pagar.todayCents)}
            tone={pagar.todayCents > 0 ? "bad" : undefined}
            sub={pagar.overdueCents > 0 ? <span className="text-red-600">{formatMoney(pagar.overdueCents)} atrasado</span> : "Nada atrasado"}
            href="/financeiro?tipo=pagar"
          />
        )}
        {!manager && <Stat label="Clientes" value={String(nCustomers)} href="/clientes" />}
      </div>

      {month && prevMonth && (
        <>
          <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase">Este mês</h2>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Faturamento do mês"
              value={formatMoney(month.totalCents)}
              sub={<MonthChange value={percentChange(month.totalCents, prevMonth.totalCents)} />}
              href="/relatorios?periodo=mes"
            />
            <Stat label="Vendas no mês" value={String(month.count)} sub={`ticket médio ${formatMoney(month.ticketCents)}`} href="/relatorios?periodo=mes" />
            <Stat label="Despesas pagas" value={formatMoney(monthPaid)} href="/financeiro?tipo=pagar&situacao=pagas" />
            <Stat
              label="Resultado até hoje"
              value={formatMoney(monthResult)}
              tone={monthResult < 0 ? "bad" : "good"}
              sub={`Previsto no fim do mês: ${formatMoney(monthProjected)}`}
              href="/financeiro/fluxo?periodo=mes"
            />
          </div>
          <div className="mb-8 grid gap-6 lg:grid-cols-[1fr_22rem]">
            <Card>
              <h3 className="mb-3 font-semibold">Faturamento por dia</h3>
              <div className="flex h-40 items-end gap-1" role="img" aria-label="Gráfico de faturamento por dia do mês">
                {monthDays.map((d) => {
                  const v = dailyMap.get(d) ?? 0;
                  return (
                    <div key={d} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.slice(8)}/${d.slice(5, 7)}: ${formatMoney(v)}`}>
                      <div className={cx("rounded-t", d === today ? "bg-emerald-600" : "bg-emerald-300")} style={{ height: `${(v / maxDay) * 100}%`, minHeight: v ? 2 : 0 }} />
                    </div>
                  );
                })}
              </div>
              <div className="mt-1 flex justify-between text-xs text-slate-400">
                <span>01</span>
                <span>{today.slice(8)}</span>
              </div>
            </Card>
            <Card>
              <h3 className="mb-3 font-semibold">Mais vendidos no mês</h3>
              {top.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma venda ainda este mês.</p>
              ) : (
                <BarList rows={top.map((t) => ({ label: t.name, value: t.totalCents }))} format={formatMoney} />
              )}
            </Card>
          </div>
        </>
      )}

      <Card>
        <h2 className="mb-3 font-semibold">Estoque baixo</h2>
        {lowStock.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum produto abaixo do estoque mínimo.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {lowStock.map((item) => (
              <li key={item.id} className="flex justify-between py-2">
                <Link href={`/produtos/${item.id}`} className="hover:underline">
                  {item.name}
                </Link>
                <span className="text-red-600">
                  {formatQuantity(item.stockQty)} {item.unit} (mín. {formatQuantity(item.minStock)})
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function MonthChange({ value }: { value: number | null }) {
  if (value == null) return <>Sem vendas no mês passado para comparar</>;
  const up = value >= 0;
  return (
    <span className={up ? "text-emerald-700" : "text-red-600"}>
      {up ? "▲" : "▼"} {Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs. mesmo período do mês passado
    </span>
  );
}
