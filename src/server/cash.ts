import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { expectedCash } from "@/lib/sales";

const cr = schema.cashRegisters;

type Db = typeof db;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function getOpenCashRegister(companyId: string) {
  const [row] = await db
    .select()
    .from(cr)
    .where(and(eq(cr.companyId, companyId), eq(cr.status, "open")))
    .limit(1);
  return row ?? null;
}

export async function getCashRegister(companyId: string, id: string) {
  const [row] = await db.select().from(cr).where(and(eq(cr.companyId, companyId), eq(cr.id, id))).limit(1);
  return row ?? null;
}

export async function listClosedCashRegisters(companyId: string, limit = 30) {
  return db
    .select()
    .from(cr)
    .where(and(eq(cr.companyId, companyId), eq(cr.status, "closed")))
    .orderBy(desc(cr.openedAt))
    .limit(limit);
}

export async function listCashMovements(companyId: string, cashRegisterId: string) {
  const m = schema.cashMovements;
  return db
    .select()
    .from(m)
    .where(and(eq(m.companyId, companyId), eq(m.cashRegisterId, cashRegisterId)))
    .orderBy(desc(m.createdAt));
}

export type CashSummary = {
  openingCents: number;
  suprimentosCents: number;
  sangriasCents: number;
  salesCount: number;
  salesTotalCents: number;
  changeCents: number;
  /** Recebido por forma de pagamento (dinheiro é o valor entregue, antes do troco). */
  byMethod: Record<string, number>;
  expectedCashCents: number;
};

/** Resumo do caixa: vendas concluídas (canceladas ficam de fora), suprimentos e sangrias. */
export async function getCashSummary(companyId: string, cashRegisterId: string, tx: Db | Tx = db): Promise<CashSummary> {
  const s = schema.sales;
  const p = schema.salePayments;
  const m = schema.cashMovements;

  const [[register], [salesAgg], payments, movements] = await Promise.all([
    tx.select({ openingCents: cr.openingCents }).from(cr).where(and(eq(cr.companyId, companyId), eq(cr.id, cashRegisterId))),
    tx
      .select({
        n: sql<number>`count(*)::int`,
        total: sql<number>`coalesce(sum(${s.totalCents}), 0)::int`,
        change: sql<number>`coalesce(sum(${s.changeCents}), 0)::int`,
      })
      .from(s)
      .where(and(eq(s.companyId, companyId), eq(s.cashRegisterId, cashRegisterId), eq(s.status, "completed"))),
    tx
      .select({ method: p.method, total: sql<number>`sum(${p.amountCents})::int` })
      .from(p)
      .innerJoin(s, eq(s.id, p.saleId))
      .where(and(eq(s.companyId, companyId), eq(s.cashRegisterId, cashRegisterId), eq(s.status, "completed")))
      .groupBy(p.method),
    tx
      .select({ type: m.type, total: sql<number>`sum(${m.amountCents})::int` })
      .from(m)
      .where(and(eq(m.companyId, companyId), eq(m.cashRegisterId, cashRegisterId)))
      .groupBy(m.type),
  ]);

  const byMethod: Record<string, number> = {};
  for (const row of payments) byMethod[row.method] = row.total;
  const suprimentosCents = movements.find((x) => x.type === "suprimento")?.total ?? 0;
  const sangriasCents = movements.find((x) => x.type === "sangria")?.total ?? 0;
  const openingCents = register?.openingCents ?? 0;

  return {
    openingCents,
    suprimentosCents,
    sangriasCents,
    salesCount: salesAgg.n,
    salesTotalCents: salesAgg.total,
    changeCents: salesAgg.change,
    byMethod,
    expectedCashCents: expectedCash({
      openingCents,
      suprimentosCents,
      sangriasCents,
      cashReceivedCents: byMethod.dinheiro ?? 0,
      changeCents: salesAgg.change,
    }),
  };
}
