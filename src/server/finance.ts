import "server-only";
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fromPage, type Page } from "@/server/paging";
import { dayRange, TIME_ZONE, todayISO } from "@/lib/format";
import { buildCashFlow, DEFAULT_CATEGORIES, type FinanceTypeValue } from "@/lib/finance";

const f = schema.financeEntries;

export type EntryFilter = {
  type: FinanceTypeValue;
  /** abertas = em aberto (inclui atrasadas); atrasadas; pagas; todas */
  situation: "abertas" | "atrasadas" | "pagas" | "todas";
  from?: string;
  to?: string;
  q?: string;
};

function entriesWhere(companyId: string, filter: EntryFilter) {
  const today = todayISO();
  const conds = [eq(f.companyId, companyId), eq(f.type, filter.type)];
  // Pagas filtram pela data do pagamento; as demais, pelo vencimento.
  const dateCol = filter.situation === "pagas" ? f.paidDate : f.dueDate;
  if (filter.situation === "abertas") conds.push(isNull(f.paidDate));
  if (filter.situation === "atrasadas") conds.push(isNull(f.paidDate), lt(f.dueDate, today));
  if (filter.situation === "pagas") conds.push(isNotNull(f.paidDate));
  if (filter.from) conds.push(gte(dateCol, filter.from));
  if (filter.to) conds.push(lte(dateCol, filter.to));
  const term = filter.q?.trim();
  if (term) {
    const like = `%${term}%`;
    conds.push(sql`(${f.description} ilike ${like} or ${f.category} ilike ${like} or ${f.counterparty} ilike ${like} or ${schema.customers.name} ilike ${like})`);
  }
  return and(...conds);
}

export async function listEntries(companyId: string, filter: EntryFilter, page: Page) {
  const query = db
    .select({ entry: f, customerName: schema.customers.name })
    .from(f)
    .leftJoin(schema.customers, eq(schema.customers.id, f.customerId))
    .where(entriesWhere(companyId, filter))
    .orderBy(filter.situation === "pagas" ? desc(f.paidDate) : asc(f.dueDate), asc(f.description), asc(f.id))
    .$dynamic();
  return fromPage(query, page);
}

/** Quantidade e soma do filtro inteiro (pagas somam o valor pago), não só da página mostrada. */
export async function entriesTotals(companyId: string, filter: EntryFilter) {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      total: sql<string>`coalesce(sum(case when ${f.paidDate} is not null then coalesce(${f.paidAmountCents}, 0) else ${f.amountCents} end), 0)::bigint`,
    })
    .from(f)
    .leftJoin(schema.customers, eq(schema.customers.id, f.customerId))
    .where(entriesWhere(companyId, filter));
  return { count: row.count, totalCents: Number(row.total) };
}

export async function getEntry(companyId: string, id: string) {
  const [row] = await db
    .select()
    .from(f)
    .where(and(eq(f.companyId, companyId), eq(f.id, id)))
    .limit(1);
  return row ?? null;
}

export async function listGroup(companyId: string, groupId: string) {
  return db
    .select()
    .from(f)
    .where(and(eq(f.companyId, companyId), eq(f.groupId, groupId)))
    .orderBy(asc(f.installment));
}

/** Categorias sugeridas + as que a empresa já usou. */
export async function listCategories(companyId: string, type: FinanceTypeValue) {
  const c = schema.categories;
  const [used, own] = await Promise.all([
    db
      .selectDistinct({ category: f.category })
      .from(f)
      .where(and(eq(f.companyId, companyId), eq(f.type, type), isNotNull(f.category)))
      .limit(200),
    db.select({ name: c.name }).from(c).where(and(eq(c.companyId, companyId), eq(c.kind, type))),
  ]);
  // Categorias do segmento (Configurações); empresas sem nenhuma cadastrada usam a lista padrão.
  const base = own.length ? own.map((o) => o.name) : DEFAULT_CATEGORIES[type];
  const all = new Set([...base, ...used.map((u) => u.category!).filter(Boolean)]);
  return [...all].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/** Totais em aberto: atrasado, vencendo hoje, próximos 7 dias e total em aberto. */
export async function openTotals(companyId: string, type: FinanceTypeValue, today = todayISO()) {
  const in7 = sql`(${today}::date + 7)`;
  const [row] = await db
    .select({
      overdue: sql<number>`coalesce(sum(${f.amountCents}) filter (where ${f.dueDate} < ${today}), 0)::bigint`,
      overdueCount: sql<number>`(count(*) filter (where ${f.dueDate} < ${today}))::int`,
      today: sql<number>`coalesce(sum(${f.amountCents}) filter (where ${f.dueDate} = ${today}), 0)::bigint`,
      todayCount: sql<number>`(count(*) filter (where ${f.dueDate} = ${today}))::int`,
      next7: sql<number>`coalesce(sum(${f.amountCents}) filter (where ${f.dueDate} > ${today} and ${f.dueDate} <= ${in7}), 0)::bigint`,
      total: sql<number>`coalesce(sum(${f.amountCents}), 0)::bigint`,
    })
    .from(f)
    .where(and(eq(f.companyId, companyId), eq(f.type, type), isNull(f.paidDate)));
  return {
    overdueCents: Number(row?.overdue ?? 0),
    overdueCount: row?.overdueCount ?? 0,
    todayCents: Number(row?.today ?? 0),
    todayCount: row?.todayCount ?? 0,
    next7Cents: Number(row?.next7 ?? 0),
    totalCents: Number(row?.total ?? 0),
  };
}

/** Pago/recebido por categoria no período (pela data do pagamento). */
export async function paidByCategory(companyId: string, type: FinanceTypeValue, from: string, to: string) {
  const cat = sql<string>`coalesce(${f.category}, 'Sem categoria')`;
  const rows = await db
    .select({ category: cat, total: sql<number>`coalesce(sum(${f.paidAmountCents}), 0)::bigint`, count: sql<number>`count(*)::int` })
    .from(f)
    .where(and(eq(f.companyId, companyId), eq(f.type, type), gte(f.paidDate, from), lte(f.paidDate, to)))
    .groupBy(cat)
    .orderBy(sql`2 desc`);
  return rows.map((r) => ({ category: r.category, count: r.count, totalCents: Number(r.total) }));
}

/**
 * Fluxo de caixa diário: vendas do PDV (sem a parte no crediário, que entra quando a parcela é recebida) + contas recebidas - contas pagas (realizado)
 * e, para o que está em aberto, a previsão pelo vencimento.
 * Contas em aberto já vencidas entram na previsão de hoje (ainda precisam ser pagas/recebidas).
 */
export async function cashFlow(companyId: string, from: string, to: string) {
  const today = todayISO();
  const start = dayRange(from)!.from;
  const end = dayRange(to)!.to;
  const s = schema.sales;
  // Agrupa pela data, não pelo texto dela: com muitas vendas, montar o texto linha a linha dobra o tempo.
  const localDate = sql`(${s.createdAt} at time zone ${sql.raw(`'${TIME_ZONE}'`)})::date`;
  const localDay = sql<string>`to_char(${localDate}, 'YYYY-MM-DD')`;
  const paidDay = sql<string>`to_char(${f.paidDate}, 'YYYY-MM-DD')`;
  // Atrasadas aparecem em "hoje" na previsão.
  const dueDay = sql<string>`to_char(greatest(${f.dueDate}, ${today}::date), 'YYYY-MM-DD')`;

  const [sales, paidRows, openRows] = await Promise.all([
    db
      .select({ date: localDay, cents: sql<number>`sum(${s.totalCents} - ${s.creditCents})::bigint` })
      .from(s)
      .where(and(eq(s.companyId, companyId), eq(s.status, "completed"), gte(s.createdAt, start), lt(s.createdAt, end)))
      .groupBy(localDate),
    db
      .select({ date: paidDay, type: f.type, cents: sql<number>`sum(${f.paidAmountCents})::bigint` })
      .from(f)
      .where(and(eq(f.companyId, companyId), gte(f.paidDate, from), lte(f.paidDate, to)))
      .groupBy(paidDay, f.type),
    db
      .select({ date: dueDay, type: f.type, cents: sql<number>`sum(${f.amountCents})::bigint` })
      .from(f)
      .where(
        and(
          eq(f.companyId, companyId),
          isNull(f.paidDate),
          sql`greatest(${f.dueDate}, ${today}::date) between ${from}::date and ${to}::date`,
        ),
      )
      // Agrupa pela posição: a data de hoje vira parâmetro e o Postgres não reconhece a mesma expressão.
      .groupBy(sql`1`, sql`2`),
  ]);

  const amounts = <T extends { date: string; cents: number }>(rows: T[]) => rows.map((r) => ({ date: r.date, cents: Number(r.cents) }));
  return buildCashFlow(from, to, {
    sales: amounts(sales),
    received: amounts(paidRows.filter((r) => r.type === "receber")),
    paid: amounts(paidRows.filter((r) => r.type === "pagar")),
    toReceive: amounts(openRows.filter((r) => r.type === "receber")),
    toPay: amounts(openRows.filter((r) => r.type === "pagar")),
  });
}
