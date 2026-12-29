import "server-only";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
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
  /** Parcelas do crediário recebidas com este caixa aberto, por forma. Não são venda nova. */
  installmentsByMethod: Record<string, number>;
  expectedCashCents: number;
};

/** Resumo do caixa: vendas concluídas (canceladas ficam de fora), parcelas recebidas, suprimentos e sangrias. */
async function inSeries<T extends readonly unknown[]>(queries: { [K in keyof T]: PromiseLike<T[K]> }): Promise<T> {
  const out: unknown[] = [];
  for (const q of queries as readonly PromiseLike<unknown>[]) out.push(await q);
  return out as unknown as T;
}

export async function getCashSummary(companyId: string, cashRegisterId: string, tx: Db | Tx = db): Promise<CashSummary> {
  const s = schema.sales;
  const p = schema.salePayments;
  const m = schema.cashMovements;
  const f = schema.financeEntries;

  // Numa transação as consultas vão em série: um cliente do pg não deve receber consultas simultâneas.
  const run = tx === db ? Promise.all.bind(Promise) : inSeries;
  const [[register], [salesAgg], payments, movements, installments] = await run([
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
      .where(and(eq(m.companyId, companyId), eq(m.cashRegisterId, cashRegisterId), isNull(m.canceledAt)))
      .groupBy(m.type),
    tx
      .select({ method: f.paymentMethod, total: sql<number>`coalesce(sum(${f.paidAmountCents}), 0)::int` })
      .from(f)
      .where(and(eq(f.companyId, companyId), eq(f.cashRegisterId, cashRegisterId), isNotNull(f.paidDate)))
      .groupBy(f.paymentMethod),
  ]);

  const byMethod: Record<string, number> = {};
  for (const row of payments) byMethod[row.method] = row.total;
  const installmentsByMethod: Record<string, number> = {};
  for (const row of installments) if (row.method) installmentsByMethod[row.method] = row.total;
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
    installmentsByMethod,
    expectedCashCents: expectedCash({
      openingCents,
      suprimentosCents,
      sangriasCents,
      cashReceivedCents: byMethod.dinheiro ?? 0,
      changeCents: salesAgg.change,
      installmentsCashCents: installmentsByMethod.dinheiro ?? 0,
    }),
  };
}

export type MovementResult = { ok: true } | { ok: false; message: string };

export async function lockOpenRegister(tx: Tx, companyId: string) {
  const [register] = await tx
    .select({ id: cr.id })
    .from(cr)
    .where(and(eq(cr.companyId, companyId), eq(cr.status, "open")))
    .for("update");
  return register ?? null;
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Sangria ou suprimento no caixa aberto. Trava o caixa (como venda, cancelamento e fechamento)
 * e recusa sangria maior que o dinheiro esperado na gaveta.
 */
export async function registerCashMovement(input: {
  companyId: string;
  userId: string | null;
  type: "sangria" | "suprimento";
  amountCents: number;
  notes: string | null;
  /** Não informa o saldo da gaveta na recusa (quem não vê o faturamento). */
  hideExpected?: boolean;
}): Promise<MovementResult> {
  return db.transaction(async (tx) => {
    const register = await lockOpenRegister(tx, input.companyId);
    if (!register) return { ok: false, message: "Nenhum caixa aberto." };
    if (input.type === "sangria") {
      const { expectedCashCents } = await getCashSummary(input.companyId, register.id, tx);
      if (input.amountCents > expectedCashCents) {
        return {
          ok: false,
          message: input.hideExpected
            ? "A sangria é maior que o dinheiro que deveria estar na gaveta. Confira o valor ou chame o responsável."
            : `A sangria de ${money(input.amountCents)} é maior que o dinheiro esperado na gaveta (${money(Math.max(0, expectedCashCents))}).`,
        };
      }
    }
    await tx.insert(schema.cashMovements).values({
      companyId: input.companyId,
      cashRegisterId: register.id,
      type: input.type,
      amountCents: input.amountCents,
      notes: input.notes,
      userId: input.userId,
    });
    return { ok: true };
  });
}

/**
 * Desfaz uma sangria ou um suprimento do caixa ainda aberto. Fica no histórico como desfeito.
 * `manager` (permissão conferir_caixa) desfaz qualquer um; os outros, só o que lançaram.
 */
export async function cancelCashMovement(input: {
  companyId: string;
  userId: string | null;
  manager: boolean;
  movementId: string;
}): Promise<MovementResult> {
  return db.transaction(async (tx) => {
    const register = await lockOpenRegister(tx, input.companyId);
    if (!register) return { ok: false, message: "Só dá para desfazer com o caixa aberto." };
    const m = schema.cashMovements;
    const [mov] = await tx
      .select()
      .from(m)
      .where(and(eq(m.companyId, input.companyId), eq(m.id, input.movementId), eq(m.cashRegisterId, register.id)));
    if (!mov) return { ok: false, message: "Movimento não encontrado neste caixa." };
    if (mov.canceledAt) return { ok: false, message: "Esse movimento já foi desfeito." };
    if (!input.manager && mov.userId !== input.userId) {
      return { ok: false, message: "Só quem lançou ou quem pode corrigir o caixa dos outros desfaz." };
    }
    if (mov.type === "suprimento") {
      const { expectedCashCents } = await getCashSummary(input.companyId, register.id, tx);
      if (expectedCashCents - mov.amountCents < 0) {
        return { ok: false, message: "Desfazer esse suprimento deixaria a gaveta negativa. Desfaça antes a sangria." };
      }
    }
    await tx
      .update(m)
      .set({ canceledAt: new Date(), canceledBy: input.userId })
      .where(and(eq(m.id, mov.id), isNull(m.canceledAt)));
    return { ok: true };
  });
}
