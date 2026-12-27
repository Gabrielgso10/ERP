import "server-only";
import { totalCommissionCents } from "@/lib/commission";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { dayRange, TIME_ZONE } from "@/lib/format";

/**
 * Relatórios de faturamento. Fonte: vendas concluídas do PDV (canceladas ficam de fora).
 * Valores por item já descontam o desconto da venda proporcionalmente, então a soma
 * dos itens bate com o total faturado.
 */

const s = schema.sales;
const it = schema.saleItems;

function range(from: string, to: string) {
  return { start: dayRange(from)!.from, end: dayRange(to)!.to };
}

function salesWhere(companyId: string, from: string, to: string) {
  const { start, end } = range(from, to);
  return and(eq(s.companyId, companyId), eq(s.status, "completed"), gte(s.createdAt, start), lt(s.createdAt, end));
}

// Agrupa pela data, não pelo texto dela: com muitas vendas, montar o texto linha a linha dobra o tempo.
const localDate = sql`(${s.createdAt} at time zone ${sql.raw(`'${TIME_ZONE}'`)})::date`;
/** Valor líquido do item: total do item x (total da venda / subtotal). */
const netItem = sql<number>`coalesce(sum(round(${it.totalCents}::numeric * ${s.totalCents} / nullif(${s.subtotalCents}, 0))), 0)::bigint`;

export type RevenueSummary = { count: number; totalCents: number; discountCents: number; ticketCents: number };

export async function revenueSummary(companyId: string, from: string, to: string): Promise<RevenueSummary> {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${s.totalCents}), 0)::bigint`,
      discount: sql<number>`coalesce(sum(${s.discountCents}), 0)::bigint`,
    })
    .from(s)
    .where(salesWhere(companyId, from, to));
  const count = row?.count ?? 0;
  const totalCents = Number(row?.total ?? 0);
  return {
    count,
    totalCents,
    discountCents: Number(row?.discount ?? 0),
    ticketCents: count ? Math.round(totalCents / count) : 0,
  };
}

export async function revenueByDay(companyId: string, from: string, to: string) {
  const rows = await db
    .select({
      date: sql<string>`to_char(${localDate}, 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${s.totalCents}), 0)::bigint`,
    })
    .from(s)
    .where(salesWhere(companyId, from, to))
    .groupBy(localDate)
    .orderBy(localDate);
  return rows.map((r) => ({ date: r.date, count: r.count, totalCents: Number(r.total) }));
}

export type ItemRevenue = { key: string; name: string; quantity: number; sales: number; totalCents: number };

/** Faturamento por produto ou por serviço, do que mais vendeu para o que menos vendeu. */
export async function revenueByItem(
  companyId: string,
  from: string,
  to: string,
  kind: "product" | "service" | "all",
  limit = 500,
): Promise<ItemRevenue[]> {
  // Agrupa pelo cadastro; itens cujo cadastro foi excluído agrupam pelo nome gravado na venda.
  // Primeiro soma e corta no limite; só depois busca os nomes, para não carregar o cadastro em cada item vendido.
  const orphan = sql<string | null>`case when ${it.productId} is null and ${it.serviceId} is null then ${it.description} end`;
  const sums = db
    .select({
      productId: it.productId,
      serviceId: it.serviceId,
      orphan: orphan.as("orphan"),
      description: sql<string>`max(${it.description})`.as("description"),
      kind: it.kind,
      quantity: sql<string>`coalesce(sum(${it.quantity}), 0)`.as("quantity"),
      sales: sql<number>`count(distinct ${s.id})::int`.as("sales"),
      total: netItem.as("total"),
    })
    .from(it)
    .innerJoin(s, eq(s.id, it.saleId))
    .where(and(salesWhere(companyId, from, to), kind === "all" ? undefined : eq(it.kind, kind)))
    .groupBy(it.productId, it.serviceId, orphan, it.kind)
    .orderBy(sql`${netItem} desc`)
    .limit(limit)
    .as("sums");
  const rows = await db
    .select({
      key: sql<string>`coalesce(${sums.productId}::text, ${sums.serviceId}::text, 'desc:' || ${sums.orphan})`,
      name: sql<string>`coalesce(${schema.products.name}, ${schema.services.name}, ${sums.description})`,
      kind: sums.kind,
      quantity: sums.quantity,
      sales: sums.sales,
      total: sums.total,
    })
    .from(sums)
    .leftJoin(schema.products, eq(schema.products.id, sums.productId))
    .leftJoin(schema.services, eq(schema.services.id, sums.serviceId))
    .orderBy(sql`${sums.total} desc`);
  return rows.map((r) => ({
    key: r.key,
    name: kind === "all" ? `${r.name}${r.kind === "service" ? " (serviço)" : ""}` : r.name,
    quantity: Number(r.quantity),
    sales: r.sales,
    totalCents: Number(r.total),
  }));
}

export type ProfessionalRevenue = {
  professionalId: string | null;
  name: string;
  sales: number;
  servicesCents: number;
  productsCents: number;
  totalCents: number;
  ticketCents: number;
  estimated: boolean;
  commissionCents: number;
};

/** Faturamento por profissional (salão/barbearia). Vendas sem profissional aparecem numa linha própria. */
export async function revenueByProfessional(companyId: string, from: string, to: string): Promise<ProfessionalRevenue[]> {
  // Uma divisão por venda. O restante fica nos serviços para que os centavos fechem.
  const perSale = db
    .select({
      professionalId: s.professionalId,
      estimated: sql<boolean>`bool_or(${it.commissionCents} is null)`.as("estimated"),
      recorded: sql<number>`sum(${it.commissionCents})`.as("recorded"),
      total: s.totalCents,
      products: sql<number>`coalesce(round(
        sum(${it.totalCents}) filter (where ${it.kind} = 'product')::numeric
        * ${s.totalCents} / nullif(${s.subtotalCents}, 0)
      ), 0)`.as("net_products"),
    })
    .from(s)
    .innerJoin(it, and(eq(it.saleId, s.id), eq(it.companyId, s.companyId)))
    .where(salesWhere(companyId, from, to))
    .groupBy(s.id)
    .as("per_sale");
  const pr = schema.professionals;
  const rows = await db
    .select({
      professionalId: perSale.professionalId,
      estimated: perSale.estimated,
      recorded: sql<number>`sum(${perSale.recorded})`,
      name: sql<string | null>`max(${pr.name})`,
      commissionBps: sql<number>`coalesce(max(${pr.commissionBps}), 0)::int`,
      productCommissionBps: sql<number>`coalesce(max(${pr.productCommissionBps}), 0)::int`,
      sales: sql<number>`count(*)::int`,
      services: sql<number>`sum(${perSale.total} - ${perSale.products})`,
      products: sql<number>`sum(${perSale.products})`,
    })
    .from(perSale)
    .leftJoin(pr, and(eq(pr.id, perSale.professionalId), eq(pr.companyId, companyId)))
    .groupBy(perSale.professionalId, perSale.estimated);
  return rows
    .map((r) => {
      const servicesCents = Number(r.services);
      const productsCents = Number(r.products);
      const totalCents = servicesCents + productsCents;
      return {
        professionalId: r.professionalId,
        name: r.professionalId ? (r.name ?? "Profissional excluído") : "Sem profissional",
        sales: r.sales,
        servicesCents,
        productsCents,
        totalCents,
        ticketCents: r.sales ? Math.round(totalCents / r.sales) : 0,
        estimated: r.estimated,
        commissionCents: r.estimated
          ? totalCommissionCents(servicesCents, r.commissionBps, productsCents, r.productCommissionBps)
          : Number(r.recorded),
      };
    })
    .sort((a, b) => (a.professionalId == null ? 1 : b.professionalId == null ? -1 : b.totalCents - a.totalCents));
}

/** Recebido por forma de pagamento. O troco é descontado do dinheiro. */
export async function revenueByPayment(companyId: string, from: string, to: string) {
  const p = schema.salePayments;
  const [rows, [change]] = await Promise.all([
    db
      .select({
        method: p.method,
        sales: sql<number>`count(distinct ${s.id})::int`,
        total: sql<number>`coalesce(sum(${p.amountCents}), 0)::bigint`,
      })
      .from(p)
      .innerJoin(s, eq(s.id, p.saleId))
      .where(salesWhere(companyId, from, to))
      .groupBy(p.method),
    db
      .select({ total: sql<number>`coalesce(sum(${s.changeCents}), 0)::bigint` })
      .from(s)
      .where(salesWhere(companyId, from, to)),
  ]);
  const changeCents = Number(change?.total ?? 0);
  return rows
    .map((r) => ({
      method: r.method,
      sales: r.sales,
      totalCents: Number(r.total) - (r.method === "dinheiro" ? changeCents : 0),
    }))
    .sort((a, b) => b.totalCents - a.totalCents);
}
