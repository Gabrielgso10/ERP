import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDaysISO, eachDay } from "@/lib/finance";
import { TIME_ZONE } from "@/lib/format";

/**
 * Histórico do cliente: compras no PDV, o que ele mais leva, atendimentos da agenda
 * e contas em aberto. Tudo filtrado pela empresa.
 */

const s = schema.sales;
const it = schema.saleItems;
const a = schema.appointments;
const pr = schema.professionals;
const f = schema.financeEntries;

const localDay = (col: typeof s.createdAt) =>
  sql<string>`to_char((${col} at time zone ${sql.raw(`'${TIME_ZONE}'`)})::date, 'YYYY-MM-DD')`;

export async function customerSalesSummary(companyId: string, customerId: string) {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${s.totalCents}), 0)::bigint`,
      first: sql<string | null>`min(${localDay(s.createdAt)})`,
      last: sql<string | null>`max(${localDay(s.createdAt)})`,
    })
    .from(s)
    .where(and(eq(s.companyId, companyId), eq(s.customerId, customerId), eq(s.status, "completed")));
  const count = row?.count ?? 0;
  const totalCents = Number(row?.total ?? 0);
  return {
    count,
    totalCents,
    ticketCents: count ? Math.round(totalCents / count) : 0,
    firstDate: row?.first ?? null,
    lastDate: row?.last ?? null,
  };
}

/** Últimas compras com os itens resumidos ("2x Pão francês, Corte masculino"). */
export async function customerSales(companyId: string, customerId: string, limit = 20) {
  return db
    .select({
      id: s.id,
      number: s.number,
      createdAt: s.createdAt,
      status: s.status,
      totalCents: s.totalCents,
      professionalName: pr.name,
      items: sql<string>`(
        select string_agg(
          case when si.quantity = 1 then si.description
               else trim(trailing '.' from trim(trailing '0' from si.quantity::text)) || 'x ' || si.description end,
          ', ' order by si.description)
        from sale_items si where si.sale_id = "sales"."id"
      )`,
    })
    .from(s)
    .leftJoin(pr, eq(pr.id, s.professionalId))
    .where(and(eq(s.companyId, companyId), eq(s.customerId, customerId)))
    .orderBy(desc(s.createdAt))
    .limit(limit);
}

/** O que o cliente mais compra (produtos e serviços), em vendas concluídas. */
export async function customerFavorites(companyId: string, customerId: string, limit = 5) {
  const rows = await db
    .select({
      description: it.description,
      kind: it.kind,
      times: sql<number>`count(distinct ${s.id})::int`,
      total: sql<number>`coalesce(sum(${it.totalCents}), 0)::bigint`,
    })
    .from(it)
    .innerJoin(s, eq(s.id, it.saleId))
    .where(and(eq(s.companyId, companyId), eq(s.customerId, customerId), eq(s.status, "completed")))
    .groupBy(it.description, it.kind)
    .orderBy(sql`count(distinct ${s.id}) desc`, sql`sum(${it.totalCents}) desc`)
    .limit(limit);
  return rows.map((r) => ({ ...r, totalCents: Number(r.total) }));
}

/** Contagem dos atendimentos por situação, para "veio 8 vezes, faltou 1". */
export async function customerAppointmentStats(companyId: string, customerId: string) {
  const [row] = await db
    .select({
      done: sql<number>`count(*) filter (where ${a.status} = 'atendido')::int`,
      noShow: sql<number>`count(*) filter (where ${a.status} = 'faltou')::int`,
      canceled: sql<number>`count(*) filter (where ${a.status} = 'cancelado')::int`,
      upcoming: sql<number>`count(*) filter (where ${a.status} in ('agendado', 'confirmado') and ${a.startsAt} >= now())::int`,
      favoritePro: sql<string | null>`(
        select p2.name from appointments a2 join professionals p2 on p2.id = a2.professional_id
        where a2.company_id = ${companyId} and a2.customer_id = ${customerId} and a2.status = 'atendido'
        group by p2.name order by count(*) desc limit 1
      )`,
    })
    .from(a)
    .where(and(eq(a.companyId, companyId), eq(a.customerId, customerId)));
  return row ?? { done: 0, noShow: 0, canceled: 0, upcoming: 0, favoritePro: null };
}

/** Contas a receber em aberto do cliente (fiado, pacote...). */
export async function customerOpenReceivables(companyId: string, customerId: string) {
  return db
    .select({ id: f.id, description: f.description, dueDate: f.dueDate, amountCents: f.amountCents })
    .from(f)
    .where(and(eq(f.companyId, companyId), eq(f.customerId, customerId), eq(f.type, "receber"), isNull(f.paidDate)))
    .orderBy(f.dueDate)
    .limit(20);
}

/** Clientes ativos com data de nascimento (para a lista de aniversariantes). */
export async function customersWithBirthday(companyId: string, today: string, days: number) {
  const dates = eachDay(today, addDaysISO(today, days)).map((d) => d.slice(5));
  // Quem nasceu em 29/02 comemora em outro dia nos anos comuns: a conta exata fica com upcomingBirthdays.
  if (dates.includes("02-28") || dates.includes("03-01")) dates.push("02-29");
  const c = schema.customers;
  return db
    .select({ id: c.id, name: c.name, phone: c.phone, birthDate: c.birthDate })
    .from(c)
    .where(and(eq(c.companyId, companyId), eq(c.active, true), inArray(sql`to_char(${c.birthDate}, 'MM-DD')`, dates)))
    .limit(10000);
}
