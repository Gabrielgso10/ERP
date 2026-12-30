import "server-only";
import { TIME_ZONE, todayISO } from "@/lib/format";
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { StockReason } from "@/db/schema";
import { countRows, fromPage, type Page } from "@/server/paging";
import { averageCostCents, toMilli } from "@/lib/stock";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Erro de regra de negócio do estoque/compras/produção: a mensagem pode ir para a tela. */
export class StockError extends Error {}

const p = schema.products;
const m = schema.stockMovements;

export type StockMove = {
  companyId: string;
  productId: string;
  /** Positivo = entrada, negativo = saída (string com 3 casas). */
  quantity: string;
  reason: StockReason;
  userId?: string | null;
  notes?: string | null;
  saleId?: string | null;
  purchaseId?: string | null;
  productionId?: string | null;
  /**
   * Custo unitário de uma entrada (compra/produção): recalcula o custo médio do produto.
   * Sem ele, o custo do produto não muda e a movimentação registra o custo atual.
   */
  entryCostCents?: number | null;
};

/**
 * Trava vários produtos de uma vez, em ordem de id. Quem mexe em mais de um produto na mesma transação
 * chama isto antes: todas as transações pegam as travas na mesma ordem e não há deadlock.
 */
export async function lockProducts(tx: Tx, companyId: string, productIds: (string | null)[]) {
  const ids = [...new Set(productIds.filter((id): id is string => Boolean(id)))].sort();
  if (ids.length < 2) return;
  await tx
    .select({ id: p.id })
    .from(p)
    .where(and(eq(p.companyId, companyId), inArray(p.id, ids)))
    .orderBy(asc(p.id))
    .for("update");
}

/**
 * Único caminho para mexer no estoque: trava o produto, aplica a quantidade,
 * recalcula o custo médio nas entradas e grava a movimentação com o saldo final.
 */
export async function applyStockMove(tx: Tx, move: StockMove) {
  const [row] = await tx
    .select({ stockQty: p.stockQty, costCents: p.costCents })
    .from(p)
    .where(and(eq(p.companyId, move.companyId), eq(p.id, move.productId)))
    .for("update");
  if (!row) throw new StockError("Produto não encontrado.");
  if (toMilli(move.quantity) === 0) return { balance: row.stockQty, costCents: row.costCents };

  const entry = move.entryCostCents != null && toMilli(move.quantity) > 0;
  const newCost = entry ? averageCostCents(row.stockQty, row.costCents, move.quantity, move.entryCostCents!) : row.costCents;
  const [updated] = await tx
    .update(p)
    .set({ stockQty: sql`${p.stockQty} + ${move.quantity}::numeric`, costCents: newCost })
    .where(eq(p.id, move.productId))
    .returning({ stockQty: p.stockQty });

  await tx.insert(m).values({
    companyId: move.companyId,
    productId: move.productId,
    quantity: move.quantity,
    reason: move.reason,
    balanceAfter: updated.stockQty,
    unitCostCents: entry ? move.entryCostCents! : row.costCents,
    notes: move.notes ?? null,
    saleId: move.saleId ?? null,
    purchaseId: move.purchaseId ?? null,
    productionId: move.productionId ?? null,
    userId: move.userId ?? null,
  });
  return { balance: updated.stockQty, costCents: newCost };
}

/** Inventário: deixa o estoque igual ao contado e registra a diferença. */
export async function setStockTo(tx: Tx, companyId: string, productId: string, counted: string, userId: string, notes: string | null) {
  const [row] = await tx
    .select({ stockQty: p.stockQty })
    .from(p)
    .where(and(eq(p.companyId, companyId), eq(p.id, productId)))
    .for("update");
  if (!row) return null;
  const delta = toMilli(counted) - toMilli(row.stockQty);
  if (delta === 0) return 0;
  await applyStockMove(tx, {
    companyId,
    productId,
    quantity: (delta / 1000).toFixed(3),
    reason: "inventario",
    userId,
    notes: notes ?? `Contado: ${Number(counted).toLocaleString("pt-BR")}`,
  });
  return delta;
}

/* ------------------------------- consultas ------------------------------ */

/** No ou abaixo do mínimo, ou negativo (vendeu mais do que havia), mesmo sem mínimo definido. */
const lowStockSql = sql`((${p.minStock} > 0 and ${p.stockQty} <= ${p.minStock}) or ${p.stockQty} < 0)`;

/** Produtos ativos no ou abaixo do estoque mínimo (ou negativos), do mais crítico para o menos. */
export async function lowStockProducts(companyId: string, limit = 200, onlyForSale = false) {
  return db
    .select({
      id: p.id,
      name: p.name,
      unit: p.unit,
      stockQty: p.stockQty,
      minStock: p.minStock,
      costCents: p.costCents,
      sellable: p.sellable,
    })
    .from(p)
    .where(and(eq(p.companyId, companyId), eq(p.active, true), lowStockSql, onlyForSale ? eq(p.sellable, true) : undefined))
    .orderBy(sql`${p.stockQty} >= 0`, sql`${p.stockQty} / nullif(${p.minStock}, 0)`, asc(p.name))
    .limit(limit);
}

export async function countLowStock(companyId: string, onlyForSale = false) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(p)
    .where(and(eq(p.companyId, companyId), eq(p.active, true), lowStockSql, onlyForSale ? eq(p.sellable, true) : undefined));
  return r?.n ?? 0;
}

/** Datas comprovadas pelos documentos da mesma empresa. A compra parcial já é entrada.
 * Ajustes positivos e contagens provam a presença do item, sem reiniciar o prazo.
 * Estornos, perdas e uso interno nunca são giro. */
function activityByProduct(companyId: string) {
  const { sales: s, productions: pr, purchases: pu } = schema;
  const sold = sql`${m.reason} = 'venda' and ${s.status} = 'completed' and ${s.canceledAt} is null`;
  const made = sql`${m.reason} = 'producao' and ${pr.id} is not null and ${pr.canceledAt} is null`;
  const purchased = sql`${m.reason} = 'compra' and ${pu.status} <> 'cancelado' and ${pu.canceledAt} is null`;
  const day = sql`(${m.createdAt} at time zone ${TIME_ZONE})::date`;
  return db.select({
    productId: m.productId,
    // Sem o documento não dá para decidir se a saída foi estornada. Uma saída
    // confirmada posterior resolve a dúvida sobre a data do último giro.
    unlinkedOut: sql<string | null>`max(${day}) filter (where ${m.quantity} < 0 and (
      (${m.reason} = 'venda' and ${s.id} is null) or (${m.reason} = 'producao' and ${pr.id} is null)
    ))`.as("unlinked_out"),
    lastOut: sql<string | null>`max(${day}) filter (where ${m.quantity} < 0 and ((${sold}) or (${made})))`.as("last_out"),
    firstIn: sql<string | null>`min(${day}) filter (where ${m.quantity} > 0 and (
      ${m.reason} in ('estoque_inicial', 'ajuste', 'inventario') or (${purchased}) or (${made})
    ))`.as("first_in"),
  }).from(m)
    .leftJoin(s, and(eq(s.companyId, m.companyId), eq(s.id, m.saleId)))
    .leftJoin(pr, and(eq(pr.companyId, m.companyId), eq(pr.id, m.productionId)))
    .leftJoin(pu, and(eq(pu.companyId, m.companyId), eq(pu.id, m.purchaseId)))
    .where(eq(m.companyId, companyId)).groupBy(m.productId).as("activity");
}

export type StockFilter = {
  q?: string;
  category?: string;
  situacao?: "baixo" | "zerado" | "todos" | "parado" | "desconhecido";
  tipo?: "venda" | "insumo" | "todos";
  idleDays?: number;
  today?: string;
  costs?: boolean;
};

// A posição comum e o inventário não precisam ler o histórico.
function stockSelection(companyId: string, f: StockFilter) {
  const activity = activityByProduct(companyId);
  const withActivity = f.situacao === "parado" || f.situacao === "desconhecido";
  const days = sql<number | null>`case
    when ${activity.unlinkedOut} is null or ${activity.lastOut} >= ${activity.unlinkedOut}
    then ${f.today ?? todayISO()}::date - coalesce(${activity.lastOut}, ${activity.firstIn})
  end`;
  const conds: SQL[] = [eq(p.companyId, companyId), eq(p.active, true)];
  const term = f.q?.trim();
  if (term) conds.push(sql`(${p.name} ilike ${`%${term}%`} or ${p.sku} ilike ${`%${term}%`} or ${p.barcode} ilike ${`%${term}%`})`);
  if (f.category) conds.push(eq(p.category, f.category));
  if (f.situacao === "baixo") conds.push(lowStockSql);
  if (f.situacao === "zerado") conds.push(sql`${p.stockQty} <= 0`);
  if (f.tipo === "venda") conds.push(eq(p.sellable, true));
  if (f.tipo === "insumo") conds.push(eq(p.sellable, false));
  if (withActivity) {
    conds.push(sql`${p.stockQty} > 0`, f.situacao === "parado"
      ? sql`${days} >= ${f.idleDays ?? 90}`
      : sql`(${days} is null or ${days} < 0)`);
  }
  return { activity, withActivity, days, where: and(...conds) };
}

/** Totais do filtro inteiro: quantos produtos, valor pelo custo, no mínimo e zerados. */
export async function stockTotals(companyId: string, f: StockFilter = {}) {
  const { activity, withActivity, where } = stockSelection(companyId, f);
  const query = db
    .select({
      count: sql<number>`count(*)::int`,
      value: f.costs ? sql<string>`coalesce(sum(round(${p.stockQty} * ${p.costCents})) filter (where ${p.stockQty} > 0), 0)::bigint` : sql<number>`0`,
      low: sql<number>`(count(*) filter (where ${lowStockSql}))::int`,
      zero: sql<number>`(count(*) filter (where ${p.stockQty} <= 0))::int`,
    })
    .from(p)
    .$dynamic();
  if (withActivity) query.leftJoin(activity, eq(activity.productId, p.id));
  const [r] = await query.where(where);
  return { count: r.count, valueCents: Number(r.value), low: r.low, zero: r.zero };
}

export async function stockPosition(companyId: string, f: StockFilter = {}, page: Page = { limit: 5000, offset: 0 }) {
  const { activity, withActivity, days, where } = stockSelection(companyId, f);
  const query = db
    .select({
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      unit: p.unit,
      category: p.category,
      sellable: p.sellable,
      stockQty: p.stockQty,
      minStock: p.minStock,
      costCents: f.costs ? p.costCents : sql<number>`0`,
      days: withActivity ? days : sql<null>`null`,
      sinceEntry: withActivity ? sql<boolean>`${activity.lastOut} is null` : sql<boolean>`false`,
    })
    .from(p)
    .$dynamic();
  if (withActivity) query.leftJoin(activity, eq(activity.productId, p.id));
  query.where(where).orderBy(...(f.situacao === "parado" ? [desc(days)] : []), asc(p.name), asc(p.id));
  return fromPage(query, page);
}

export type MovementFilter = { productId?: string; productionId?: string; reason?: StockReason; from?: Date; to?: Date };

function movementsWhere(companyId: string, f: MovementFilter) {
  const conds: SQL[] = [eq(m.companyId, companyId)];
  if (f.productId) conds.push(eq(m.productId, f.productId));
  if (f.productionId) conds.push(eq(m.productionId, f.productionId));
  if (f.reason) conds.push(eq(m.reason, f.reason));
  if (f.from) conds.push(gte(m.createdAt, f.from));
  if (f.to) conds.push(lt(m.createdAt, f.to));
  return and(...conds);
}

export async function countMovements(companyId: string, f: MovementFilter = {}) {
  return countRows(m, movementsWhere(companyId, f));
}

export async function listMovements(companyId: string, f: MovementFilter, page: Page) {
  const query = db
    .select({
      id: m.id,
      createdAt: m.createdAt,
      quantity: m.quantity,
      reason: m.reason,
      balanceAfter: m.balanceAfter,
      unitCostCents: m.unitCostCents,
      notes: m.notes,
      saleId: m.saleId,
      purchaseId: m.purchaseId,
      productionId: m.productionId,
      productId: m.productId,
      productName: p.name,
      unit: p.unit,
      userName: schema.users.name,
      saleNumber: schema.sales.number,
      purchaseNumber: schema.purchases.number,
      productionNumber: schema.productions.number,
    })
    .from(m)
    .innerJoin(p, eq(p.id, m.productId))
    .leftJoin(schema.users, eq(schema.users.id, m.userId))
    .leftJoin(schema.sales, eq(schema.sales.id, m.saleId))
    .leftJoin(schema.purchases, eq(schema.purchases.id, m.purchaseId))
    .leftJoin(schema.productions, eq(schema.productions.id, m.productionId))
    .where(movementsWhere(companyId, f))
    .orderBy(desc(m.createdAt), desc(m.id))
    .$dynamic();
  return fromPage(query, page);
}
