import { Suspense } from "react";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarDays,
  ChartColumn,
  Check,
  PackageCheck,
  PackageX,
  Receipt,
  Scale,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { and, count, countDistinct, eq, min } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { ButtonLink, Card, PageHeader, cx } from "@/components/ui";
import { BarList } from "@/components/period-filter";
import { RevenueChart } from "@/components/revenue-chart";
import { groupNav, navFor, segmentTip } from "@/lib/config";
import { can, canSeeAllProducts } from "@/lib/permissions";
import { companyTerms, hasModule } from "@/lib/segments";
import { birthdayLabel, birthdayMessage, upcomingBirthdays, whatsappLink } from "@/lib/customers";
import { customersWithBirthday } from "@/server/customer-history";
import { countToday } from "@/server/agenda";
import { revenueByDay, revenueByItem, revenueSummary } from "@/server/reports";
import { cashFlow, openTotals } from "@/server/finance";
import { countLowStock, lowStockProducts, stockTotals } from "@/server/stock";
import { RowLink } from "@/components/row-link";
import { Qty } from "@/components/quantity";
import { formatDateTime, formatMoney, formatQuantity, todayISO } from "@/lib/format";
import { onboardingPending, onboardingSteps } from "@/lib/onboarding";
import { certificateWarning } from "@/lib/fiscal/certificado-aviso";
import { addMonths, daysInMonth, eachDay, monthEnd, monthStart, percentChange, sumBy } from "@/lib/finance";

export const metadata = { title: "Painel" };

function Stat({
  label,
  value,
  sub,
  href,
  tone,
  icon: Icon,
  highlight,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  href?: string;
  tone?: "bad" | "good";
  icon: LucideIcon;
  /** O número principal do bloco, em destaque. */
  highlight?: boolean;
}) {
  const body = (
    <Card
      className={cx(
        "h-full",
        highlight && "border-emerald-900! bg-emerald-900! text-white",
        href && "transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md",
        href && !highlight && "group-hover:border-emerald-300",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={cx("text-sm", highlight ? "text-emerald-50/80" : "text-slate-500")}>{label}</p>
        <Icon className={cx("size-5 shrink-0", highlight ? "text-honey" : "text-emerald-600")} aria-hidden />
      </div>
      <p
        className={cx(
          "mt-1 text-2xl font-bold tracking-tight tabular-nums",
          !highlight && !tone && "text-slate-900",
          tone === "bad" && "text-red-600",
          tone === "good" && "text-success-700",
        )}
      >
        {value}
      </p>
      {sub && <div className={cx("mt-1 text-xs", highlight ? "text-emerald-50/70" : "text-slate-500")}>{sub}</div>}
    </Card>
  );
  return href ? (
    <RowLink href={href} className="group rounded-lg">
      {body}
    </RowLink>
  ) : (
    body
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ bemvindo?: string }> }) {
  const session = await requireSession();
  const company = await getCurrentCompany();
  const { bemvindo } = await searchParams;
  const t = companyTerms(company);
  const has = (m: Parameters<typeof hasModule>[1]) => hasModule(company, m);
  // Os primeiros passos passam por cadastros, equipe e configurações: só para quem acessa os três.
  const manager = can(session, "configuracoes") && can(session, "equipe") && can(session, "produtos");
  const finance = can(session, "financeiro") && has("financeiro");
  const revenue = can(session, "faturamento");
  const reports = can(session, "relatorios");
  const clients = can(session, "clientes");
  const products = has("produtos") && can(session, "consulta");
  const today = todayISO();
  const mFrom = monthStart(today);
  // Mesmo pedaço do mês passado (1 até o mesmo dia), para comparar de forma justa.
  const prevFrom = addMonths(mFrom, -1);
  const prevDay = Math.min(Number(today.slice(8)), daysInMonth(Number(prevFrom.slice(0, 4)), Number(prevFrom.slice(5, 7))));
  const prevTo = `${prevFrom.slice(0, 8)}${String(prevDay).padStart(2, "0")}`;

  const onlyForSale = !canSeeAllProducts(session);
  const agenda = has("agenda") && can(session, "agenda");
  const fd = schema.fiscalDocuments;
  const [counts, lowStock, nLow, idle, day, month, prevMonth, daily, receber, pagar, flow, withBirthday, agendaToday, [toCheck], [contingency], certRow] = await Promise.all([
    Promise.all(
      [schema.customers, schema.products, schema.services].map((t) =>
        db.select({ n: count() }).from(t).where(eq(t.companyId, company.id)).then((r) => r[0].n),
      ),
    ),
    products ? lowStockProducts(company.id, 10, onlyForSale) : [],
    products ? countLowStock(company.id, onlyForSale) : 0,
    has("produtos") && can(session, "estoque")
      ? stockTotals(company.id, { situacao: "parado", today, idleDays: company.idleStockDays, costs: can(session, "custos") })
      : null,
    revenue ? revenueSummary(company.id, today, today) : null,
    reports ? revenueSummary(company.id, mFrom, today) : null,
    reports ? revenueSummary(company.id, prevFrom, prevTo) : null,
    reports ? revenueByDay(company.id, mFrom, today) : [],
    finance ? openTotals(company.id, "receber", today) : null,
    finance ? openTotals(company.id, "pagar", today) : null,
    finance ? cashFlow(company.id, mFrom, monthEnd(today)) : [],
    clients ? customersWithBirthday(company.id, today, 7) : [],
    agenda ? countToday(company.id, today) : null,
    // NFC-e em contingência tem prazo para transmitir: avisa no painel de quem vende.
    db.select({ n: count() }).from(fd).where(and(eq(fd.companyId, company.id), eq(fd.needsCheck, true))),
    db.select({ n: count(), oldest: min(fd.createdAt) }).from(fd).where(and(eq(fd.companyId, company.id), eq(fd.status, "contingencia"))),
    // Certificado A1 perto de vencer: sem ele as notas param de sair.
    db
      .select({ validTo: schema.fiscalSettings.certValidTo })
      .from(schema.fiscalSettings)
      .where(eq(schema.fiscalSettings.companyId, company.id))
      .then((r) => r[0] ?? null),
  ]);
  const certWarning = certificateWarning(certRow?.validTo ?? null);
  // Quem troca o certificado vê desde 30 dias; quem só vende, só na reta final (ou vencido), para avisar.
  const canFixCert = can(session, "configuracoes");
  const showCert =
    certWarning && (canFixCert || (can(session, "vender") && (certWarning.level === "urgente" || certWarning.level === "vencido")));
  const birthdays = upcomingBirthdays(withBirthday, today, 7);
  const from = company.tradeName ?? company.name;
  const [nCustomers, nProducts, nServices] = counts;
  const isNew = nCustomers + nProducts + nServices < 3;
  const steps = manager ? await loadOnboarding(company.id, { produtos: has("produtos"), servicos: has("servicos"), agenda: has("agenda") }, nProducts, nServices, Boolean(company.logoVersion), t) : [];
  const showSteps = onboardingPending(steps);

  // Sem números do negócio, o painel vira a porta de entrada para as telas da pessoa.
  const shortcuts = groupNav(navFor(company, session)).flatMap((g) => g.items).filter((i) => i.href !== "/painel");

  const flowToDate = flow.filter((r) => r.date <= today);
  const monthPaid = sumBy(flowToDate, (r) => r.paidCents);
  const monthIn = sumBy(flowToDate, (r) => r.salesCents + r.receivedCents);
  const monthResult = monthIn - monthPaid;
  const monthProjected = flow.at(-1)?.projectedBalanceCents ?? 0;

  const dailyMap = new Map(daily.map((d) => [d.date, d.totalCents]));
  const monthDays = eachDay(mFrom, today);

  return (
    <>
      <PageHeader
        title={`Olá, ${session.name.split(" ")[0]}!`}
        actions={can(session, "vender") && <ButtonLink href="/pdv">{t.pdv}</ButtonLink>}
      />
      {(isNew || bemvindo) && (
        <p className="mb-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {bemvindo ? "Tudo pronto! " : ""}
          {segmentTip(company.segment)}
          {manager && (
            <>
              {" "}
              Módulos, nomes das telas e categorias ficam em{" "}
              <Link href="/configuracoes" className="font-medium underline">
                Configurações
              </Link>
              .
            </>
          )}
        </p>
      )}

      {showCert && (
        <p
          role={certWarning.level === "urgente" || certWarning.level === "vencido" ? "alert" : "status"}
          className={cx(
            "mb-6 rounded-md border px-4 py-3 text-sm",
            certWarning.level === "vencido" || certWarning.level === "urgente"
              ? "border-red-300 bg-red-50 text-red-900"
              : certWarning.level === "atencao"
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-emerald-200 bg-emerald-50 text-emerald-900",
          )}
        >
          <strong>Certificado digital:</strong> {certWarning.text}{" "}
          {canFixCert ? (
            <Link href="/configuracoes/fiscal" className="font-medium underline">
              Enviar o certificado novo
            </Link>
          ) : (
            "Avise o administrador."
          )}
        </p>
      )}
      {toCheck.n > 0 && (
        <p role="alert" className="mb-6 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <strong>{toCheck.n} NFC-e a conferir na SEFAZ:</strong> o envio ficou sem resposta e a nota pode ter sido autorizada.{" "}
          {can(session, "notas") ? (
            <Link href="/notas" className="font-medium underline">
              Ver em Notas fiscais
            </Link>
          ) : (
            "Avise o administrador."
          )}
        </p>
      )}
      {contingency.n > 0 && contingency.oldest && (
        <p role="status" className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>{contingency.n} NFC-e em contingência</strong> aguardando envio à SEFAZ. A mais antiga é de {formatDateTime(contingency.oldest)}. Transmita assim que a conexão voltar, até o fim do primeiro dia útil após a emissão.{" "}
          {can(session, "notas") ? (
            <Link href="/notas" className="font-medium underline">
              Transmitir em Notas fiscais
            </Link>
          ) : (
            "Avise o administrador, ou use Transmitir agora na venda."
          )}
        </p>
      )}
      {showSteps && (
        <Card className="mb-6">
          <h2 className="font-semibold">Primeiros passos</h2>
          <div aria-hidden className="mt-3 mb-2 h-2 rounded-full bg-slate-100">
            <div
              className="h-2 origin-left animate-grow-x rounded-full bg-honey"
              style={{ width: `${(steps.filter((s) => s.done).length / steps.length) * 100}%` }}
            />
          </div>
          <p className="mb-3 text-sm text-slate-500">
            {steps.filter((s) => s.done).length} de {steps.length} feitos. Este guia some quando os passos principais estiverem prontos.
          </p>
          <ol className="grid gap-2 sm:grid-cols-2">
            {steps.map((s) => (
              <li key={s.key}>
                <Link
                  href={s.href}
                  className={cx(
                    "flex items-center gap-2 rounded-md border px-3 py-2 text-sm active:scale-[0.99]",
                    s.done ? "border-success-200 bg-success-50 text-success-900" : "border-slate-200 hover:border-success-400",
                  )}
                >
                  <span aria-hidden className={cx("grid size-5 shrink-0 place-items-center rounded-full text-xs", s.done ? "bg-success-600 text-white" : "border border-slate-300")}>
                    {s.done && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className={cx(s.done && "line-through decoration-success-400")}>{s.label}</span>
                  {s.optional && !s.done && <span className="ml-auto text-xs text-slate-400">opcional</span>}
                  <span className="sr-only">{s.done ? "(feito)" : "(a fazer)"}</span>
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {!revenue && shortcuts.length > 0 && (
        <nav aria-label="Atalhos" className="mb-8 flex flex-wrap gap-3">
          {shortcuts.map((s) => (
            <ButtonLink key={s.href} href={s.href} variant="secondary" className="px-5 py-3">
              {s.label}
            </ButtonLink>
          ))}
        </nav>
      )}
      {(day || agendaToday || finance || products || clients) && <h2 className="mb-3 text-lg font-bold text-slate-900">Hoje</h2>}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {day && (
          <Stat
            label="Faturamento de hoje" icon={TrendingUp} highlight
            value={formatMoney(day.totalCents)}
            sub={`${day.count} venda(s) · ticket médio ${formatMoney(day.ticketCents)}`}
            href="/vendas"
          />
        )}
        {agendaToday && (
          <Stat
            label={`${t.agenda} de hoje`} icon={CalendarDays}
            value={`${agendaToday.pending} a atender`}
            sub={`${agendaToday.done} atendido(s) · ${agendaToday.noShow} falta(s)`}
            href="/agenda"
          />
        )}
        {receber && (
          <Stat
            label="A receber hoje" icon={ArrowDownToLine}
            value={formatMoney(receber.todayCents)}
            sub={receber.overdueCents > 0 ? <span className="text-red-600">{formatMoney(receber.overdueCents)} atrasado</span> : "Nada atrasado"}
            href="/financeiro?tipo=receber"
          />
        )}
        {pagar && (
          <Stat
            label="A pagar hoje" icon={ArrowUpFromLine}
            value={formatMoney(pagar.todayCents)}
            tone={pagar.todayCents > 0 ? "bad" : undefined}
            sub={pagar.overdueCents > 0 ? <span className="text-red-600">{formatMoney(pagar.overdueCents)} atrasado</span> : "Nada atrasado"}
            href="/financeiro?tipo=pagar"
          />
        )}
        {products && (
          <Stat
            label="Estoque baixo"
            icon={lowStock.length ? PackageX : PackageCheck}
            value={nLow ? `${nLow} produto(s)` : "Tudo em ordem"}
            tone={lowStock.length ? "bad" : undefined}
            sub={lowStock.length ? "No estoque mínimo ou abaixo" : "Nenhum produto no mínimo"}
            href={can(session, "estoque") ? "/estoque?situacao=baixo" : "/produtos"}
          />
        )}
        {idle && idle.count > 0 && (
          <Stat
            label="Estoque parado"
            icon={PackageX}
            value={`${idle.count} produto(s)`}
            sub={`${company.idleStockDays}+ dias sem saída${can(session, "custos") ? " · Saldo atual a custo de " + formatMoney(idle.valueCents) : ""}`}
            href="/estoque?situacao=parado"
          />
        )}
        {!manager && clients && <Stat label={t.clientes} icon={Users} value={String(nCustomers)} href="/clientes" />}
      </div>

      {month && prevMonth && (
        <>
          <h2 className="mb-3 text-lg font-bold text-slate-900">Este mês</h2>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Faturamento do mês" icon={ChartColumn}
              value={formatMoney(month.totalCents)}
              sub={<MonthChange value={percentChange(month.totalCents, prevMonth.totalCents)} />}
              href={has("relatorios") ? "/relatorios?periodo=mes" : undefined}
            />
            <Stat label="Vendas no mês" icon={Receipt} value={String(month.count)} sub={`ticket médio ${formatMoney(month.ticketCents)}`} href={has("relatorios") ? "/relatorios?periodo=mes" : undefined} />
            {finance && <Stat label="Despesas pagas" icon={Wallet} value={formatMoney(monthPaid)} href="/financeiro?tipo=pagar&situacao=pagas" />}
            {finance && <Stat
              label="Resultado até hoje" icon={Scale}
              value={formatMoney(monthResult)}
              tone={monthResult < 0 ? "bad" : "good"}
              sub={<>Previsto no fim do mês: <span className="whitespace-nowrap">{formatMoney(monthProjected)}</span></>}
              href="/financeiro/fluxo?periodo=mes"
            />}
          </div>
          <div className="mb-8 grid gap-6 lg:grid-cols-[1fr_22rem]">
            <Card>
              <h3 className="mb-3 font-semibold">Faturamento por dia</h3>
              <RevenueChart days={monthDays.map((d) => ({ date: d, cents: dailyMap.get(d) ?? 0 }))} today={today} />
            </Card>
            <Card>
              <h3 className="mb-3 font-semibold">Mais vendidos no mês</h3>
              {/* A conta mais demorada da tela: chega depois, sem segurar o resto do painel. */}
              <Suspense fallback={<p className="min-h-40 text-sm text-slate-500">Somando as vendas...</p>}>
                <TopItems companyId={company.id} from={mFrom} to={today} />
              </Suspense>
            </Card>
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {clients && (
          <Card>
            <h2 className="mb-3 flex items-center justify-between font-semibold">
              Aniversariantes da semana
              <Link href="/clientes?ver=aniversariantes" className="text-sm font-normal text-emerald-700 hover:underline">
                Ver todos
              </Link>
            </h2>
            {birthdays.length === 0 ? (
              <p className="text-sm text-slate-500">Ninguém faz aniversário nos próximos 7 dias.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {birthdays.slice(0, 8).map(({ row, info }) => {
                  const wa = whatsappLink(row.phone, birthdayMessage(row.name, from));
                  return (
                    <li key={row.id} className="flex items-center justify-between gap-2 py-2">
                      <RowLink href={`/clientes/${row.id}`} className="hover:underline">
                        🎂 {row.name} <span className="text-slate-500">· {info.turning} anos</span>
                      </RowLink>
                      <span className="flex items-center gap-3">
                        <span className={info.inDays === 0 ? "font-medium text-amber-700" : "text-slate-600"}>{birthdayLabel(info)}</span>
                        {wa && (
                          <a href={wa} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline">
                            WhatsApp
                          </a>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
        {products && (
          <Card>
            <h2 className="mb-3 flex items-center justify-between font-semibold">
              Estoque baixo
              {can(session, "compras") && has("compras") && lowStock.length > 0 && (
                <Link href="/compras/nova?sugestao=1" className="text-sm font-normal text-emerald-700 hover:underline">
                  Fazer pedido de compra
                </Link>
              )}
            </h2>
            {lowStock.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum produto abaixo do estoque mínimo.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {lowStock.map((item) => (
                  <li key={item.id} className="flex justify-between py-2">
                    <RowLink href={`/produtos/${item.id}`} className="hover:underline">
                      {item.name}
                    </RowLink>
                    <span className="text-red-600">
                      <Qty value={item.stockQty} unit={item.unit} /> ({Number(item.minStock) > 0 ? `mín. ${formatQuantity(item.minStock)} ${item.unit}` : "negativo, confira"})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

async function TopItems({ companyId, from, to }: { companyId: string; from: string; to: string }) {
  const top = await revenueByItem(companyId, from, to, "all", 5);
  if (top.length === 0) return <p className="text-sm text-slate-500">Nenhuma venda ainda este mês.</p>;
  return <BarList rows={top.map((t) => ({ label: t.name, value: t.totalCents }))} format={formatMoney} />;
}

function MonthChange({ value }: { value: number | null }) {
  if (value == null) return <>Sem vendas no mês passado para comparar</>;
  const up = value >= 0;
  return (
    <span className={up ? "text-success-700" : "text-red-600"}>
      {up ? "▲" : "▼"} {Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs. mesmo período do mês passado
    </span>
  );
}

async function loadOnboarding(
  companyId: string,
  modules: { produtos: boolean; servicos: boolean; agenda: boolean },
  products: number,
  services: number,
  hasLogo: boolean,
  terms: { produtos: string; servicos: string; profissionais: string },
) {
  const first = <T,>(rows: T[]) => rows[0];
  const [pros, withHours, users, sales, fiscal] = await Promise.all([
    db.select({ n: count() }).from(schema.professionals).where(eq(schema.professionals.companyId, companyId)).then(first),
    db
      .select({ n: countDistinct(schema.professionalHours.professionalId) })
      .from(schema.professionalHours)
      .innerJoin(schema.professionals, eq(schema.professionals.id, schema.professionalHours.professionalId))
      .where(eq(schema.professionals.companyId, companyId))
      .then(first),
    db.select({ n: count() }).from(schema.users).where(eq(schema.users.companyId, companyId)).then(first),
    db.select({ n: count() }).from(schema.sales).where(eq(schema.sales.companyId, companyId)).then(first),
    db.select({ cnpj: schema.fiscalSettings.cnpj }).from(schema.fiscalSettings).where(eq(schema.fiscalSettings.companyId, companyId)).then(first),
  ]);
  return onboardingSteps(
    {
      modules,
      products,
      services,
      professionals: pros.n,
      professionalsWithHours: withHours.n,
      users: users.n,
      sales: sales.n,
      fiscalConfigured: Boolean(fiscal?.cnpj),
      hasLogo,
    },
    terms,
  );
}
