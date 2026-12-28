/** Fechar o caixa e cancelar uma venda ao mesmo tempo: o esperado gravado tem que bater com o resumo. */
import { afterAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("caixa sob concorrência", async () => {
  const { db, schema } = await import("@/db");
  const { and, eq } = await import("drizzle-orm");
  const { cancelSale } = await import("@/server/sales");
  const { getCashSummary } = await import("@/server/cash");
  const companies: string[] = [];

  afterAll(async () => {
    for (const id of companies) {
      await db.delete(schema.salePayments).where(eq(schema.salePayments.companyId, id));
      await db.delete(schema.sales).where(eq(schema.sales.companyId, id));
      await db.delete(schema.cashRegisters).where(eq(schema.cashRegisters.companyId, id));
      await db.delete(schema.companies).where(eq(schema.companies.id, id));
    }
  });

  async function setup() {
    const companyId = randomUUID();
    companies.push(companyId);
    await db.insert(schema.companies).values({ id: companyId, name: "Teste caixa" });
    const [cash] = await db.insert(schema.cashRegisters).values({ companyId }).returning();
    const [sale] = await db
      .insert(schema.sales)
      .values({ companyId, number: 1, cashRegisterId: cash.id, subtotalCents: 199, totalCents: 199 })
      .returning();
    await db.insert(schema.salePayments).values({ companyId, saleId: sale.id, method: "dinheiro", amountCents: 199 });
    const session = { companyId, userId: null as unknown as string, role: "owner" as const, permissions: null, name: "Teste", ver: 1 };
    return { companyId, cashId: cash.id, saleId: sale.id, session };
  }

  // O mesmo caminho do fechamento: trava o caixa, calcula o resumo e grava o esperado.
  async function close(companyId: string, pauseAfterSummary: Promise<void>) {
    return db.transaction(async (tx) => {
      const cr = schema.cashRegisters;
      const [register] = await tx.select({ id: cr.id }).from(cr).where(and(eq(cr.companyId, companyId), eq(cr.status, "open"))).for("update");
      const summary = await getCashSummary(companyId, register.id, tx);
      await pauseAfterSummary;
      await tx.update(cr).set({ status: "closed", closedAt: new Date(), expectedCashCents: summary.expectedCashCents }).where(eq(cr.id, register.id));
      return summary.expectedCashCents;
    });
  }

  it("cancelamento durante o fechamento espera e é recusado; o esperado gravado bate com o resumo", async () => {
    const { companyId, cashId, saleId, session } = await setup();
    const gate = Promise.withResolvers<void>();
    const closing = close(companyId, gate.promise);
    await new Promise((r) => setTimeout(r, 50));
    const canceling = cancelSale(session, saleId, "teste de concorrência");
    await new Promise((r) => setTimeout(r, 100));
    gate.resolve();
    const expected = await closing;
    await expect(canceling).rejects.toThrow(/já foi fechado/);
    const [sale] = await db.select({ status: schema.sales.status }).from(schema.sales).where(eq(schema.sales.id, saleId));
    expect(sale.status).toBe("completed");
    expect(expected).toBe((await getCashSummary(companyId, cashId)).expectedCashCents);
  });

  it("cancelamento que trava o caixa primeiro termina antes e o fechamento já vê a venda cancelada", async () => {
    const { companyId, cashId, saleId, session } = await setup();
    await cancelSale(session, saleId, "teste de concorrência");
    const expected = await close(companyId, Promise.resolve());
    expect(expected).toBe((await getCashSummary(companyId, cashId)).expectedCashCents);
    expect(expected).toBe(0);
  });
});
